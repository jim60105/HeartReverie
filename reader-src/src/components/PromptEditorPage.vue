<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useChapterNav } from "@/composables/useChapterNav";
import { useChatInput } from "@/composables/useChatInput";
import { usePromptEditor } from "@/composables/usePromptEditor";
import PromptEditor from "./PromptEditor.vue";
import PromptPreview from "./PromptPreview.vue";

const { getBackendContext } = useChapterNav();
const { inputText, syncToStory } = useChatInput();
const { serializeCurrent } = usePromptEditor();

const showPreview = ref(false);
const previewRef = ref<InstanceType<typeof PromptPreview> | null>(null);

const previewContext = computed(() => {
  const ctx = getBackendContext();
  return {
    series: ctx.series ?? "",
    story: ctx.story ?? "",
  };
});

// The story selector in the header can load another story while this page is
// open, and no ChatInput is mounted here that would switch the text with it.
watch(previewContext, ({ series, story }) => syncToStory(series, story), { immediate: true });

// What the editor shows now, saved or not.
const currentTemplate = computed(() => serializeCurrent());

function togglePreview() {
  showPreview.value = !showPreview.value;
}

function handleSaved() {
  if (showPreview.value) {
    previewRef.value?.fetchPreview();
  }
}
</script>

<template>
  <div class="editor-page">
    <div class="editor-page-main">
      <PromptEditor @preview="togglePreview" @saved="handleSaved" />
    </div>
    <div v-if="showPreview" class="editor-page-preview">
      <PromptPreview
        ref="previewRef"
        :series="previewContext.series"
        :story="previewContext.story"
        :message="inputText"
        :template="currentTemplate"
      />
    </div>
  </div>
</template>

<style scoped>
.editor-page {
  display: flex;
  gap: 16px;
  flex: 1;
  min-height: 0;
}

.editor-page-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.editor-page-preview {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-left: 1px solid var(--border-color);
}

@media (max-width: 767px) {
  .editor-page {
    flex-direction: column;
  }

  .editor-page-preview {
    border-left: none;
    border-top: 1px solid var(--border-color);
  }
}
</style>
