// Shared composable for resolving widget options:
// - prefers `x-options-url` (fetched via apiFetch with auth header, on mount and again when the
//   `optionsRevision` of the form context changes)
// - falls back to `enum` on failure or when no URL
//
// Returns reactive { options, loading, fetchError }.

import { inject, onMounted, ref, watch } from "vue";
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

export function useFieldOptions(schema: JsonSchema): OptionResolverState {
  const options = ref<ResolvedOption[]>(enumOptions(schema));
  const loading = ref(false);
  const fetchError = ref<string | null>(null);

  const url = schema["x-options-url"];
  if (typeof url === "string" && url.length > 0) {
    let latest = 0;
    const load = async (): Promise<void> => {
      const run = ++latest;
      loading.value = true;
      let list = enumOptions(schema);
      let error: string | null = null;
      try {
        const res = await apiFetch(url, { throwOnError: false });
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
        // Skip an answer that a newer request has overtaken.
        if (run === latest) {
          options.value = list;
          fetchError.value = error;
          loading.value = false;
        }
      }
    };
    onMounted(load);
    const context = inject(FormContextKey, null);
    watch(() => context?.optionsRevision, load);
  }

  return { options, loading, fetchError };
}
