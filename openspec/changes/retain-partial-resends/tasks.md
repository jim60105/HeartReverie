# Tasks

Run commands from the core repository root in an isolated checkout. Use temporary synthetic data, stub every upstream request and keep real configuration, stories and sibling repositories out of the checks.

## 1. Classify replacement output

- [ ] 1.1 Implement the reason union and decision table in `writer/types/story.ts`, `writer/lib/llm-stream-frames.ts`, `chat-stream.ts`, `chat-types.ts` and `chat-stream-and-persist.ts`. Extend `llm_stream_frames_test.ts` and `chat_resend_test.ts` for both provider formats, token caps, sticky filters, missing/unknown reasons, EOF, rejected reads and split final frames. Replace the previous filtered-body and interrupted-body rollback assertions.
- [ ] 1.2 Exercise the body probe before acceptance: whitespace, reasoning-only channels and inline wrappers, user preamble and hook-erased content must restore the original. Test arbitrary nonblank output without editorial heuristics. Verify explicit error frames, client abort, disconnect and local failures restore the old version, late cancellation preserves a terminal result, and nonreplacement modes keep their existing behavior.

## 2. Persist and deliver incomplete status

- [ ] 2.1 Extend `resend-journal.ts`, `chapter-set-aside.ts` and `chat-chapter-finalize.ts` with the transactional companion in design. Test loss before and after commit, marker write failure, previous partial rollback, absent usage and subsequent full success. Expect exactly the matching reason after recovery.
- [ ] 2.2 Implement companion reads and lifecycle in `story-chapter-io.ts`, chapter and branch routes and full plugin replacement. Add `tests/writer/routes/incomplete_chapter_test.ts` to check single/batch reload, branch, delete/reuse, rewind, edit, append and replacement. Confirm no metadata in prompts or exported narrative.
- [ ] 2.3 Wire `incompleteReason` through HTTP results, `writer/types/ws.ts`, `routes/ws-chat.ts` and `ws-subscribe.ts`. In `chat_test.ts` and `ws_test.ts` verify the same partial outcome and one success for each transport, unchanged first-send semantics, reason-only subscription changes and failure without success on cancellation or missing body. Document response fields in `docs/reference/api.md`.

- [ ] 2.4 In `incomplete_chapter_test.ts` inject failure between full chapter publication and marker removal and between deletion and number reuse. Reopen through single, batch and subscription reads. Assert no stale reason even for identical rewritten bytes; verify valid branch and insertion revisions still identify the partial answer.

## 3. Keep the reader in sync

- [ ] 3.1 Update `reader-src/src/types/index.ts`, `useChatApi.ts`, `useChapterNav.ts` and `ContentArea.vue` for immediate feedback and durable current-chapter indication. Add mocked cases to `useChatApi.test.ts`, `useChapterNav.test.ts` and `ContentArea.test.ts` for correlation, reload, navigation, polling and identical text with changed status. Update `docs/author/writer-ui.md` and `AGENTS.md` with the outcome table and stop behavior.
- [ ] 3.2 Run `(cd reader-src && bun --no-env-file --bun x --no-install vitest run useChatApi.test.ts useChapterNav.test.ts ContentArea.test.ts)` and `bun run build:reader`; expect no network attempts or type failures.

## 4. Integration checks

- [ ] 4.1 Run `bun test --no-env-file --isolate ./tests/writer/lib/llm_stream_frames_test.ts ./tests/writer/lib/chat_resend_test.ts ./tests/writer/routes/incomplete_chapter_test.ts ./tests/writer/routes/chat_test.ts ./tests/writer/routes/ws_test.ts` and `bun run typecheck`; expect pass.
- [ ] 4.2 Run `bun run fmt` and `bun run lint` per core implementation rules; expect no lint errors and keep changes scoped.
