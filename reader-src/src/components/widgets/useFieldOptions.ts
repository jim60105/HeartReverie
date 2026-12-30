// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import { computed, inject, onBeforeUnmount, ref, watch } from "vue";
import type { Ref } from "vue";
import { FormContextKey, type JsonSchema } from "@/lib/widget-registry";
import { apiFetch } from "@/lib/api";

export interface ResolvedOption {
  value: string;
  label: string;
}

export interface OptionResolverState {
  options: Ref<ResolvedOption[]>;
  loading: Ref<boolean>;
  fetchError: Ref<string | null>;
  canFetchManually: Ref<boolean>;
  fetchManually: () => void;
}

function enumOptions(schema: JsonSchema): ResolvedOption[] {
  const raw = schema["enum"];
  if (!Array.isArray(raw)) return [];
  return raw.map((v) => ({ value: String(v), label: String(v) }));
}

/**
 * Adds the selected values that no option offers, so that the user sees and
 * can remove them.
 */
export function withSelected(options: ResolvedOption[], selected: string[]): ResolvedOption[] {
  const missing = [...new Set(selected)].filter(
    (value) => !options.some((option) => option.value === value),
  );
  return [...options, ...missing.map((value) => ({ value, label: value }))];
}

/** Resolve suggestions without ever changing the selected values. */
export function useFieldOptions(schema: JsonSchema): OptionResolverState {
  const fallback = enumOptions(schema);
  const options = ref<ResolvedOption[]>(fallback);
  const loading = ref(false);
  const fetchError = ref<string | null>(null);
  const context = inject(FormContextKey, null);
  const url = schema["x-options-url"];
  const dynamic = typeof url === "string" && url.length > 0;
  const canFetchManually = computed(() => dynamic && context?.optionsReady === true);
  let latest = 0;
  let controller: AbortController | undefined;

  function invalidate(): void {
    latest++;
    controller?.abort();
    controller = undefined;
    loading.value = false;
  }

  async function load(manual: boolean): Promise<void> {
    if (!dynamic || !context?.optionsReady) return;
    invalidate();
    const run = latest;
    controller = new AbortController();
    loading.value = true;
    let list = fallback;
    let error: string | null = null;
    try {
      const target = new URL(url, window.location.href);
      if (
        (target.protocol !== "https:" && target.protocol !== "http:") ||
        target.origin !== window.location.origin
      ) {
        error = "選項網址必須與閱讀器同源";
        return;
      }
      const res = await apiFetch(target, {
        throwOnError: false,
        redirect: "error",
        signal: controller.signal,
        headers: manual ? { "X-HeartReverie-Options-Intent": "manual" } : undefined,
      });
      if (!res.ok) {
        error = `載入選項失敗（${res.status}）`;
        return;
      }
      const data: unknown = await res.json();
      if (
        data &&
        typeof data === "object" &&
        Array.isArray((data as { options?: unknown }).options)
      ) {
        list = (data as { options: unknown[] }).options
          .map((item) => {
            if (item && typeof item === "object") {
              const o = item as Record<string, unknown>;
              if (typeof o.value === "string") {
                return {
                  value: o.value,
                  label: typeof o.label === "string" ? o.label : o.value,
                };
              }
            }
            return null;
          })
          .filter((x): x is ResolvedOption => x !== null);
      } else if (Array.isArray(data)) {
        // Tolerate older `string[]` shape from existing endpoints.
        list = (data as unknown[]).map((v) => ({
          value: String(v),
          label: String(v),
        }));
      } else {
        error = "選項格式無效";
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "網路錯誤";
    } finally {
      if (run === latest) {
        controller = undefined;
        options.value = list;
        fetchError.value = error;
        loading.value = false;
      }
    }
  }

  if (dynamic && context) {
    watch(
      [
        () => context.optionsReady,
        () => context.savedEnabled,
        () => context.rootModel.enabled !== false,
        () => context.optionsRevision,
      ],
      ([ready, saved, draft], [, wasSaved, wasDraft]) => {
        if (ready && saved && draft) void load(false);
        // A revision while disabled must leave a manual lookup alone.
        else if (!ready || (wasSaved && !saved) || (wasDraft && !draft)) invalidate();
      },
      { immediate: true },
    );
    onBeforeUnmount(invalidate);
  }

  return { options, loading, fetchError, canFetchManually, fetchManually: () => void load(true) };
}
