# Design

## Context

`readTemplate` falls back only on ENOENT. `resolveTemplateOverride` currently catches other read errors too. `renderSystemPrompt` uses a truthiness check, so an empty override can render the bundled template. `validateTemplate` already reports positions, names and allowed filters. The launcher replaces absolute host paths after `--env-file`; that fact is lost by the time the reader loads.

## Goals / Non-Goals

Keep the current validation whitelist, trusted bundled source, length limit, message-role checks, authenticated endpoints and reader-only denials. Do not execute expressions for diagnostics, invent substitutes for removed filters, silently rewrite templates, expose paths in status, or mount extra host files. No changes to plugin refusal, raw lore fallback or optional variable semantics.

## Decisions

### Selection and status

Pass the selected bytes through the prompt builders using a server-only tagged selection in `writer/types/story.ts`. Have `prompt-file.ts` create the trusted default variant only from `readTemplate(config)` returning `source: "default"`. Preserve restricted treatment of every caller-provided string, including fixture and plugin-action input. In `renderSystemPrompt` consume that variant directly instead of opening a second default using the module-global root. For callers without an explicit selection resolve the trusted default once internally. Never accept a tagged object from HTTP or WS input.

In `writer/lib/prompt-file.ts` keep the existing `readTemplate` contract. Add one selector for generation and story preview: explicit string for supported HTTP calls wins, else use `readTemplate`; missing custom selects the bundled source. WS and continue always use stored selection. Never take trust or source labels from a request. Pass custom and override strings through the existing restricted path in `template.ts`; only the internal default path may use the trusted default renderer. Reject blank overrides with a structured `vento-error` before rendering. Keep empty custom files accessible for correction in editors. On missing default or non-ENOENT read failure surface a safe error (HTTP 500 or correlated WS error), no fetch, never retry with another template. Replace divergent catches in `chat-shared.ts` and `routes/prompt.ts`. Return `X-HeartReverie-Prompt-Source: override|custom|default` for successful story previews. Preserve existing editor GET payloads including the template tree’s missing-both blank buffer.

In `writer/routes/prompt.ts` add authenticated, no-store `GET /api/prompt-status` returning only `{ readerOnly: boolean, restrictedSyntax: true, source: "custom" | "default" | "unavailable", promptRemapped: boolean }`. Derive mode from `isReaderOnly()` and selection from the same reader: blank or unreadable files are unavailable; a readable nonblank file identifies its source even when rendering later rejects an expression. Do not evaluate templates, run plugins or return input in status. In `scripts/podman-build-run.sh` retain the existing path replacement policy. Set `-e HEARTREVERIE_PROMPT_REMAPPED=1` after `--env-file` only when replacing `PROMPT_FILE`, explicitly `=0` otherwise, respecting existing last-value and quoted path parsing. Report the variable and container default without the host path; keep relative, `/app/` and `/dev/` values intact. Read the signal in `writer/lib/config.ts` with strict `=== "1"`; it confers no permissions. The status may legitimately report remapping and a custom file at the mapped location together.

### Reader feedback

Fetch status with `apiFetch` after `App.vue` unlocks. Add a shared `usePromptStatus.ts` composable and render a persistent plain-text notice inside `PassphraseGate` alongside the routed view. Show reader-only restrictions separately from restricted Vento syntax, the selected stored source and any container remap. Refresh on successful save/reset from `usePromptEditor.ts` and system save in `TemplateEditorPage.vue`. Clear status on account/session reset; avoid stale responses by request sequence. A failed status fetch must not imply writer access or block reading. Distinguish draft preview source via the response header in `PromptPreview.vue`. Do not equate an ordinary preview with a continue or resend.

Keep `template-lint.ts` and `template-preview.ts` checks ahead of compilation. Reuse `expressions`, `message`, position or line and suggestions from the existing errors in `PromptEditor.vue`, `TemplateEditorPage.vue`, `PromptPreview.vue` and `VentoErrorCard.vue`. Preserve the HTTP 422 and WS `ventoError` shapes via `chat-error-translate.ts` and `useChatApi.ts`; retain the fixture preview’s existing in-body error. Fix any lost detail at the consumer rather than changing the allowlist. Diagnostics for invalid names and filters must distinguish forbidden tokens from legal missing optional names. Retain spelling hints, guarded-variable exclusions and the template editor’s lint coordinates. Clear stale errors on the next request and preserve unsaved source. Use localized UI labels; keep API evidence plain text.

## Risks / Trade-offs

A status snapshot may lag an external disk edit. Selection at request time remains authoritative. A custom file previously treated as absent may now fail generation: document how to fix or reset it, verify a relative container path and check restricted expressions without granting writes.
