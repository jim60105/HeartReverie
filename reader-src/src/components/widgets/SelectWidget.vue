<script setup lang="ts">
// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
import { computed } from "vue";
import type { WidgetProps } from "./types";
import WidgetErrors from "./WidgetErrors.vue";
import { useFieldOptions, withSelected } from "./useFieldOptions";

const props = defineProps<WidgetProps>();
const emit = defineEmits<(e: "update:modelValue", value: string) => void>();

const { options, fetchError, canFetchManually, fetchManually } = useFieldOptions(props.schema);

const value = computed(() => {
  const v = props.modelValue;
  if (v === null || v === undefined) {
    const d = props.schema["default"];
    return typeof d === "string" ? d : "";
  }
  return typeof v === "string" ? v : String(v);
});
const shownOptions = computed(() =>
  withSelected(options.value, value.value === "" ? [] : [value.value]),
);

function onChange(ev: Event): void {
  emit("update:modelValue", (ev.target as HTMLSelectElement).value);
}

const inputId = computed(() => `f-${props.path || "root"}`);
</script>

<template>
  <div class="widget select-widget">
    <p v-if="fetchError" class="widget-fetch-error">{{ fetchError }}（已使用預設選項）</p>
    <div class="options-row">
      <select :id="inputId" class="field-input" :value="value" @change="onChange">
        <option value="" disabled>— 請選擇 —</option>
        <option v-for="opt in shownOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
      </select>
      <button v-if="canFetchManually" type="button" class="themed-btn fetch-options" @click="fetchManually">
        取得選項
      </button>
    </div>
    <WidgetErrors :errors="errors" :path="path" />
  </div>
</template>

<style scoped>
.options-row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  flex-wrap: wrap;
}
.widget-fetch-error {
  margin: 0 0 0.25rem;
  color: var(--text-italic, #c44);
  font-size: 0.8rem;
}
</style>
