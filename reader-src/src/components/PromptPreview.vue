<script setup lang="ts">
import { ref, onMounted } from "vue";
import type { ChatMessage, PromptPreviewProps, PromptPreviewResult } from "@/types";
import { apiFetch } from "@/lib/api";

const props = defineProps<PromptPreviewProps>();

const loading = ref(false);
const messages = ref<ChatMessage[]>([]);
const metaInfo = ref("");
const errorText = ref("");
const misspelledVariables = ref<PromptPreviewResult["misspelledVariables"]>([]);

const ROLE_LABELS: Record<ChatMessage["role"], string> = {
  system: "系統",
  user: "使用者",
  assistant: "助手",
};

onMounted(() => {
  void fetchPreview();
});

defineExpose({ fetchPreview });

/** Why there is nothing to render, or `null`. */
function missingInput(): string | null {
  if (!props.series || !props.story) return "尚未選擇故事，無法預覽";
  if (props.template !== undefined && props.template.trim() === "") return "範本沒有內容，無法預覽";
  return null;
}

// Only the answer to the latest request counts.
let latestRequest = 0;

async function fetchPreview() {
  const request = ++latestRequest;
  const missing = missingInput();
  if (missing !== null) {
    loading.value = false;
    messages.value = [];
    misspelledVariables.value = [];
    metaInfo.value = "";
    errorText.value = missing;
    return;
  }
  loading.value = true;
  errorText.value = "";
  messages.value = [];
  misspelledVariables.value = [];
  metaInfo.value = "載入中…";

  try {
    const body: Record<string, string> = {
      message: props.message.trim() || "(preview)", // trimmed, as the chat input sends it
    };
    if (typeof props.template === "string") {
      body.template = props.template;
    }

    const res = await apiFetch(
      `/api/stories/${encodeURIComponent(props.series)}/${encodeURIComponent(props.story)}/preview-prompt`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        throwOnError: false,
      },
    );

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const err = await res.json();
        detail = err.message || err.detail || detail;
        if (Array.isArray(err.expressions)) detail = [detail, ...err.expressions].join("\n");
        if (err.line) detail += "\n第 " + err.line + " 行";
        if (err.suggestion) detail += "\n" + err.suggestion;
      } catch {
        /* non-JSON error response */
      }
      if (request !== latestRequest) return;
      messages.value = [];
      metaInfo.value = "";
      errorText.value = `Error: ${detail}`;
      return;
    }

    const data: PromptPreviewResult = await res.json();
    if (request !== latestRequest) return;
    messages.value = Array.isArray(data.messages) ? data.messages : [];

    const metaParts: string[] = [`Messages: ${messages.value.length}`];
    const source = res.headers?.get("X-HeartReverie-Prompt-Source");
    if (source === "override") metaParts.unshift("預覽來源：編輯中的草稿");
    if (source === "default") metaParts.unshift("預覽來源：內建模板");
    if (source === "custom") metaParts.unshift("預覽來源：自訂模板");
    if (data.fragments?.length) metaParts.push(`Plugins: ${data.fragments.join(", ")}`);
    if (data.variables) metaParts.push(`Chapters: ${data.variables.previous_context ?? ""}`);
    metaInfo.value = metaParts.join(" | ");
    misspelledVariables.value = data.misspelledVariables ?? [];
  } catch (err) {
    if (request !== latestRequest) return;
    messages.value = [];
    metaInfo.value = "";
    errorText.value = `Error: ${err instanceof Error ? err.message : "Unknown error"}`;
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}
</script>

<template>
  <div class="preview-root">
    <div class="preview-header">
      <h3>📝 Prompt Preview</h3>
      <button type="button" class="themed-btn preview-refresh" :disabled="loading" @click="fetchPreview">
        更新預覽
      </button>
    </div>
    <div v-if="metaInfo" class="preview-meta">{{ metaInfo }}</div>
    <div v-if="errorText" class="preview-error">{{ errorText }}</div>
    <ul v-if="misspelledVariables.length" class="preview-hints" role="status">
      <li v-for="{ name, suggestion } in misspelledVariables" :key="name">
        變數 <code>{{ name }}</code> 不存在，會輸出空白。是否要寫成 <code>{{ suggestion }}</code>？
      </li>
    </ul>
    <div class="preview-content">
      <div
        v-for="(msg, idx) in messages"
        :key="idx"
        :class="['message-card', `message-card--${msg.role}`]"
      >
        <div class="message-card__header">
          <span :class="['role-badge', `role-badge--${msg.role}`]">
            {{ ROLE_LABELS[msg.role] ?? msg.role }}
          </span>
          <span class="role-key">{{ msg.role }}</span>
        </div>
        <pre class="message-card__body">{{ msg.content }}</pre>
      </div>
      <div v-if="!loading && !errorText && messages.length === 0" class="preview-empty">
        （無訊息）
      </div>
    </div>
  </div>
</template>

<style scoped>
.preview-root {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.preview-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--border-color);
  padding: 12px 16px;
}

.preview-meta {
  padding: 8px 16px;
  color: var(--text-label);
  font-size: 0.85em;
}

.preview-error {
  overflow: auto;
  overflow-wrap: anywhere;
  white-space: pre-line;
  padding: 8px 16px;
  color: #ff6b6b;
  font-size: 0.85em;
}

.preview-hints {
  margin: 0;
  padding: 8px 16px;
  list-style: none;
  color: #b07d2b;
  font-size: 0.85em;
}

.preview-content {
  flex: 1;
  min-height: 0;
  margin: 0;
  box-sizing: border-box;
  padding: 16px;
  overflow: auto;
  font-size: 0.85em;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.preview-empty {
  color: var(--text-label);
  font-style: italic;
}

.message-card {
  border: 1px solid var(--border-color);
  border-left-width: 4px;
  border-radius: 6px;
  background: var(--item-bg, transparent);
  display: flex;
  flex-direction: column;
}

.message-card--system {
  border-left-color: #888;
}

.message-card--user {
  border-left-color: #4a90e2;
}

.message-card--assistant {
  border-left-color: #50c878;
}

.message-card__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-color);
}

.role-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.85em;
  font-weight: 600;
  background: rgba(127, 127, 127, 0.15);
}

.role-badge--system { color: #888; }
.role-badge--user { color: #4a90e2; }
.role-badge--assistant { color: #50c878; }

.role-key {
  color: var(--text-label);
  font-family: monospace;
  font-size: 0.8em;
}

.message-card__body {
  margin: 0;
  padding: 10px 12px;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: monospace;
}
</style>

