# Tasks

Run commands from the core repository root in an isolated checkout. Use temporary synthetic data, stub every upstream request and keep real configuration, stories and sibling repositories out of the checks.

## 1. Unify source selection

- [x] 1.1 Keep `readTemplate` in `writer/lib/prompt-file.ts` and implement the shared selector for `chat-shared.ts`, `template.ts` and `routes/prompt.ts`. Extend `tests/writer/routes/prompt_test.ts`, `chat_test.ts` and `chat_continue_test.ts` for explicit overrides, missing custom, both files missing, read failure, blank custom, ignored continue override and safe default selection. Verify preview source header, no provider on failure and no bypass of custom checks.
- [x] 1.2 Add authenticated status and the remap signal to `writer/lib/config.ts`, its config type and `routes/prompt.ts`. Extend `reader_only_test.ts` and `prompt_test.ts` for safe metadata, 401, allowed checks, HTTP and WS denials, unchanged settings 404 and no writes. Document the status shape and source header in `docs/reference/api.md`.
- [x] 1.3 Pass the signal after `--env-file` in `scripts/podman-build-run.sh`. In `scripts/__tests__/shell-scripts_test.ts` reuse `makeCheckout` and `PODMAN_STUBS` for quoted and duplicate host paths, relative, `/app/`, `/dev/`, unset and unrelated overrides. Check effective arguments and no disclosure of host paths. Run `bash -n scripts/podman-build-run.sh` and `bun test --no-env-file --isolate ./scripts/__tests__/shell-scripts_test.ts`; expect pass without a real container. Document the override and remediation in `docs/self-host/configuration.md`.

- [x] 1.4 Pass the trusted default bytes through `BuildPromptFn`, the continue builder, `story.ts`, `story-prompt-builder.ts` and `RenderOptions`. Test a synthetic default root distinct from the module root and change its file after selection. Verify preview and captured provider JSON reflect the originally selected bytes, and client-provided objects cannot confer trust.

## 2. Expose mode and diagnostic evidence

- [ ] 2.1 Add `reader-src/src/composables/usePromptStatus.ts`, load after unlock in `App.vue`, refresh via `usePromptEditor.ts` and `TemplateEditorPage.vue`, and label draft source in `PromptPreview.vue`. Add a mocked `reader-src/src/components/__tests__/PromptStatus.test.ts` covering read-only and writable status, simultaneous remap and default fallback, save/reset, stale or failed responses and continuing to read.
- [ ] 2.2 Preserve restricted filter/name diagnostics in both editor flows and chat. Extend `tests/writer/lib/template_test.ts`, `routes/templates_test.ts` under `tests/writer/` and `ws_chat_error_test.ts` for allowed filters, forbidden chained filter, reserved name, guarded optional name, spelling hint and error positions. Verify no evaluation or upstream call on refusal. Exercise `VentoErrorCard`, `PromptEditor`, `TemplateEditorPage`, `PromptPreview` and `useChatApi` tests for plain-text evidence, preserved draft and cleared errors. Document the restrictions and correction paths in `docs/author/prompt-template.md`.
- [ ] 2.3 Run `(cd reader-src && bun --no-env-file --bun x --no-install vitest run PromptStatus.test.ts VentoErrorCard.test.ts PromptEditor.test.ts TemplateEditorPage.test.ts PromptPreview.test.ts useChatApi.test.ts)` and `bun run build:reader`; expect pass.

## 3. Integration checks

- [ ] 3.1 Run `bun test --no-env-file --isolate ./tests/writer/routes/prompt_test.ts ./tests/writer/routes/chat_test.ts ./tests/writer/routes/chat_continue_test.ts ./tests/writer/routes/templates_test.ts ./tests/writer/routes/reader_only_test.ts ./tests/writer/routes/ws_chat_error_test.ts ./tests/writer/lib/template_test.ts`, `bun run typecheck` and `bun run check:vento-helpers`; expect pass.
- [ ] 3.2 Run `bun run fmt` and `bun run lint` per core implementation rules; expect no lint errors and keep changes scoped.
