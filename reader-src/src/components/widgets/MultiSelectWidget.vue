<script setup lang="ts">
// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
import { computed, ref } from "vue";
import type { WidgetProps } from "./types";
import WidgetErrors from "./WidgetErrors.vue";
import { useFieldOptions, withSelected } from "./useFieldOptions";

const props = defineProps<WidgetProps>();
const emit = defineEmits<(e: "update:modelValue", value: string[]) => void>();

const itemsSchema = computed(() => {
  const items = props.schema["items"];
  return items && typeof items === "object" ? (items as Record<string, unknown>) : {};
});

const { options, fetchError, canFetchManually, fetchManually } = useFieldOptions(itemsSchema.value);
const draft = ref("");
const openList = computed(() => {
  const items = itemsSchema.value;
  return items.type === "string" && typeof items["x-options-url"] === "string" &&
    items["x-options-url"].length > 0 && !Array.isArray(items.enum);
});

const value = computed<string[]>(() => {
  const v = props.modelValue;
  if (Array.isArray(v)) return v.map((x) => String(x));
  return [];
});
const shownOptions = computed(() => {
  const items = itemsSchema.value;
  const allowed = items.enum;
  // A proxy can suggest values the schema would reject. Keep legacy selections removable.
  const choices = items["x-options-url"] && Array.isArray(allowed)
    ? options.value.filter((option) => allowed.includes(option.value))
    : options.value;
  return withSelected(choices, value.value);
});

function add(): void {
  const entry = draft.value.trim();
  if (!entry || value.value.includes(entry)) return;
  emit("update:modelValue", [...value.value, entry]);
  draft.value = "";
}

function onEnter(event: KeyboardEvent): void {
  // Safari can end composition before dispatching the confirming Enter.
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  add();
}

function toggle(opt: string): void {
  const set = new Set(value.value);
  if (set.has(opt)) set.delete(opt);
  else set.add(opt);
  emit("update:modelValue", Array.from(set));
}

function isSelected(opt: string): boolean {
  return value.value.includes(opt);
}

const inputId = computed(() => `f-${props.path || "root"}`);
</script>

<template>
  <div class="widget multi-select-widget" role="group">
    <p v-if="fetchError" class="widget-fetch-error">{{ fetchError }}（已使用預設選項）</p>
    <div class="ms-options">
      <label v-for="opt in shownOptions" :key="opt.value" class="ms-option">
        <input
          type="checkbox"
          :checked="isSelected(opt.value)"
          :value="opt.value"
          @change="toggle(opt.value)"
        />
        <span>{{ opt.label }}</span>
      </label>
    </div>
    <div v-if="openList" class="ms-entry">
      <label :for="inputId">自訂選項</label>
      <input
        :id="inputId"
        v-model="draft"
        type="text"
        class="field-input"
        autocomplete="off"
        @keydown.enter="onEnter"
      />
      <button type="button" class="themed-btn" @click="add">新增</button>
    </div>
    <button v-if="canFetchManually" type="button" class="themed-btn fetch-options" @click="fetchManually">
      取得選項
    </button>
    <WidgetErrors :errors="errors" :path="path" />
  </div>
</template>

<style scoped>
.ms-options {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
}
.ms-option {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}
.ms-entry {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-block: 0.5rem;
}
.ms-entry input {
  flex: 1;
  min-width: 0;
}
.ms-options + .fetch-options {
  margin-top: 0.5rem;
}
.widget-fetch-error {
  margin: 0 0 0.25rem;
  color: var(--text-italic, #c44);
  font-size: 0.8rem;
}
</style>
