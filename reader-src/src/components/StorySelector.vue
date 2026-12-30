<script setup lang="ts">
import { computed, ref, onMounted } from "vue";
import { useRoute } from "vue-router";
import { useStorySelector } from "@/composables/useStorySelector";
import { useStoryExport, type ExportFormat } from "@/composables/useStoryExport";
import { useChapterNav } from "@/composables/useChapterNav";
import { isReadingRoute } from "@/router/isReadingRoute";

const route = useRoute();

const {
  seriesList,
  storyList,
  selectedSeries,
  selectedStory,
  fetchSeries,
  createStory,
  navigateToStory,
} = useStorySelector();
const { exportStory } = useStoryExport();
const { loadFromBackend } = useChapterNav();

const newStoryName = ref("");
const isOpen = ref(false);
const createError = ref("");
const exportError = ref("");
const exportingFormat = ref<ExportFormat | "">("");

const canExport = computed(
  () => selectedSeries.value !== "" && selectedStory.value !== "",
);

onMounted(() => {
  fetchSeries();
});

async function handleCreate() {
  const series = selectedSeries.value;
  const name = newStoryName.value.trim();
  if (!series || !name) return;

  createError.value = "";
  try {
    await createStory(series, name);
  } catch (err: unknown) {
    createError.value = err instanceof Error ? err.message : String(err);
    return;
  }
  selectedStory.value = name;
  newStoryName.value = "";
  const onReading = isReadingRoute(route.path);
  if (onReading) {
    navigateToStory(series, name);
  } else {
    await loadFromBackend(series, name, undefined, { syncRoute: false });
  }
  isOpen.value = false;
}

async function handleLoad() {
  const series = selectedSeries.value;
  const story = selectedStory.value;
  if (!series || !story) return;
  const onReading = isReadingRoute(route.path);
  if (onReading) {
    navigateToStory(series, story);
  } else {
    await loadFromBackend(series, story, undefined, { syncRoute: false });
  }
  isOpen.value = false;
}

async function handleExport(format: ExportFormat) {
  if (!canExport.value) return;
  exportError.value = "";
  exportingFormat.value = format;
  try {
    await exportStory(selectedSeries.value, selectedStory.value, format);
    isOpen.value = false;
  } catch (err: unknown) {
    exportError.value = err instanceof Error ? err.message : "匯出失敗";
  } finally {
    exportingFormat.value = "";
  }
}
</script>

<template>
  <details
    id="story-selector-details"
    class="story-selector"
    :open="isOpen || undefined"
    @toggle="isOpen = ($event.target as HTMLDetailsElement).open"
  >
    <summary
      class="themed-btn selector-toggle"
      :aria-label="selectedStory ? '故事選擇' : undefined"
    >
      <span aria-hidden="true">📖</span><span v-if="!selectedStory"> 故事選擇</span>
    </summary>
    <div class="selector-dropdown">
      <div class="selector-fields">
        <label class="field-label">系列</label>
        <select v-model="selectedSeries" class="selector-select">
          <option value="">-- 選擇系列 --</option>
          <option v-for="s in seriesList" :key="s" :value="s">{{ s }}</option>
        </select>

        <label class="field-label">故事</label>
        <select v-model="selectedStory" class="selector-select">
          <option value="">-- 選擇故事 --</option>
          <option v-for="s in storyList" :key="s" :value="s">{{ s }}</option>
        </select>

        <label class="field-label">新故事名稱</label>
        <input
          v-model="newStoryName"
          type="text"
          placeholder="輸入新故事名稱…"
          class="selector-input"
        >

        <div class="selector-actions">
          <button class="themed-btn action-btn" @click="handleCreate">
            ✨ 建立
          </button>
          <button class="themed-btn action-btn" @click="handleLoad">
            📥 載入
          </button>
        </div>

        <p v-if="createError" class="selector-error" role="alert">
          建立故事失敗：{{ createError }}
        </p>

        <label class="field-label export-label">匯出</label>
        <div class="selector-actions export-actions">
          <button
            class="themed-btn action-btn"
            :disabled="!canExport || exportingFormat !== ''"
            data-testid="export-md"
            @click="handleExport('md')"
          >
            Markdown
          </button>
          <button
            class="themed-btn action-btn"
            :disabled="!canExport || exportingFormat !== ''"
            data-testid="export-json"
            @click="handleExport('json')"
          >
            JSON
          </button>
          <button
            class="themed-btn action-btn"
            :disabled="!canExport || exportingFormat !== ''"
            data-testid="export-txt"
            @click="handleExport('txt')"
          >
            TXT
          </button>
        </div>
        <p v-if="exportError" class="selector-error" role="alert">
          匯出失敗：{{ exportError }}
        </p>
      </div>
    </div>
  </details>
</template>

<style scoped>
.story-selector {
  position: relative;
}

.selector-toggle {
  background: var(--btn-bg);
  border: 1px solid var(--btn-border);
  color: var(--text-name);
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 0.875rem;
  font-weight: 500;
  list-style: none;
}

.selector-toggle::before {
  display: none !important;
}

.selector-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  margin-top: 4px;
  z-index: 20;
  background: var(--panel-bg);
  border: 1px solid var(--border-color);
  border-radius: 10px;
  padding: 10px;
  min-width: 280px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
}

.selector-fields {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  color: var(--text-label);
  font-size: 0.75rem;
}

.export-label {
  margin-top: 6px;
}

.selector-select,
.selector-input {
  background: var(--item-bg);
  border: 1px solid var(--item-border);
  border-radius: 6px;
  padding: 4px 8px;
  color: var(--text-main);
  font-size: var(--font-base);
  font-family: var(--font-system-ui);
}

.selector-actions {
  display: flex;
  gap: 6px;
  margin-top: 2px;
}

.action-btn {
  flex: 1;
  background: var(--btn-bg);
  border: 1px solid var(--btn-border);
  color: var(--text-name);
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
}

.action-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.selector-error {
  color: #ffb3c1;
  font-size: 0.75rem;
  margin: 4px 0 0;
}
</style>

