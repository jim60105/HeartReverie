# Design

## Context

`widget-registry.ts` resolves `items.x-options-url` to `MultiSelectWidget.vue`. `withSelected` retains absent selections only until removal. `useFieldOptions.ts` fetches unconditionally on mount and revision; `PluginSettingsPage.vue` holds the saved snapshot separately from the live form. The reader has no reason to contact a disabled plugin merely to edit its settings.

## Goals / Non-Goals

Keep the current schema and saved `string[]`. Apply one intent contract to all dynamic widgets without checking plugin names, endpoints or services. Do not turn closed enums into open lists, change remote settings, add a widget registry extension or implement external endpoint changes here.

## Decisions

### Core/plugin contract

Resolve option URLs against `window.location.href` and compare the resulting HTTP(S) origin with `window.location.origin` before invoking `apiFetch`. Use the verified URL and `redirect: "error"` for both request paths. Fetch can forward custom headers across redirects, so reject redirects before a second hop and use the existing inline error and fallback behavior. Do not change unrelated API callers.

Preserve `x-options-url: string` on the string field or its array `items` and the authenticated same-origin `GET` returning `{ options: Array<{ value: string, label: string }> }`. Use existing `apiFetch` and `X-Passphrase`. Automatic requests omit `X-HeartReverie-Options-Intent`. Only an explicit per-field fetch gesture sends `X-HeartReverie-Options-Intent: manual`. No draft values in the URL or request. Never send credentials or the intent header cross-origin. The header conveys intent, not authority; normal authentication and reader-only rules still apply.

For the separate Plugins follow-up: use the saved effective root `enabled` setting. With `enabled === false`, an option endpoint receiving absent or non-`manual` intent must return HTTP 200 `{ "options": [] }` without an upstream query. With literal `manual`, allow the normal authenticated option lookup using saved connection settings. Keep explicit test actions on their existing action endpoint. Apply this rule to every option proxy, independent of cache or refresh. No automatic test, implicit enablement or saves. Core tests use synthetic plugin names and mocked HTTP only.

### Form state

Extend `FormContextValue` in `reader-src/src/lib/widget-registry.ts` with reactive `optionsReady` and `savedEnabled` booleans. In `PluginSettingsPage.vue` derive readiness from successful settings load, saved eligibility from `originalSettings.enabled !== false` and draft eligibility from `rootModel.enabled !== false`. With no enable field, loaded settings qualify. During load, on failure and for an unavailable context, do not auto-fetch. Update the saved snapshot only on successful load or save, and retain unsaved edits on action refresh. Do not infer enablement from defaults while waiting for disk.

In `components/widgets/useFieldOptions.ts` replace independent mount/revision loads with a single immediate watcher of eligibility and `optionsRevision`. Fetch once on entry to eligibility or a qualifying revision. Invalidate older runs on disablement, remount, unmount or supersession using the existing sequence counter and abort controller. Late responses must not replace newer options or set stale errors. A revision while disabled does nothing. Expose a `fetchManually()` action after settings load in select, combobox and multi-select, active even while disabled at plugin level. Use a non-submit control; manual requests do not grant later automatic permission. Keep inline errors and enum fallback. A successful `reloadOptionsOnSuccess` action only increments the revision; it is never the manual field gesture.

### Manual values

Offer a draft and non-submit Add button alongside remote checkboxes for string items without an enum. Follow `TagsWidget.vue` trimming and update conventions. On Enter outside IME composition prevent submission, use the same add routine, ignore blanks and exact duplicates, append to the current selection without sorting or case changes, and clear the accepted draft. Retain unknown values via `withSelected`, and allow retyping after removal. Keep custom entry usable during loading, offline and with empty lists. Never write fetched options back into the model. A declared enum still constrains values, and non-remote tags retain their own widget.

## Risks / Trade-offs

Disabling an already requested field cannot recall a completed network request. Abort outstanding work and discard its answer. Explicit action refresh cannot be used as a general permission to query every disabled field.
