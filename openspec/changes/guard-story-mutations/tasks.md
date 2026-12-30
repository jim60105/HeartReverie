# Tasks

Run commands from the core repository root in an isolated checkout. Use temporary synthetic data, stub every upstream request and keep real configuration, stories and sibling repositories out of the checks.

## 1. Admit operations under lock

- [x] 1.1 Implement `withRecoveredStory` in `writer/lib/story-mutation.ts` using the generation registry and typed recovery conflict. In new `tests/writer/routes/story_mutation_test.ts` force recovery failure, retry after resolution and contention between requests. Verify no lost edit, cross-story blocking or lock leak.
- [x] 1.2 Apply the boundary in `chat-shared.ts` and `routes/plugin-actions.ts` with the preflight split in design. Drive HTTP and WS send, resend, continue and all plugin modes against unresolved state. Assert 409 or correlated error, zero provider calls and unchanged files. Preserve reader-only refusal before recovery.
- [x] 1.3 Wrap initialization, edit, delete-last, rewind and branch in `routes/chapters.ts` and `branch.ts`. Pause after acquisition to test source and destination conflicts, verify no partial branch and prove a recovered edit survives restart.
- [x] 1.4 Guard story config, story lore PUT/DELETE and story-scoped template writes in `story-config.ts`, `lore.ts` and `templates-write.ts` under `writer/routes/`. Exercise each in the mutation test including parent creation; verify global and series operations remain independent. Document the 409 recovery conflict and affected operations in `docs/reference/api.md`.

- [x] 1.5 Apply the actual-target checks in design to chapter stream opens, plugin writes, branch traversal, config and nested lore paths. In `story_mutation_test.ts` place links to another locked story at parent and leaf positions. Verify 409 or correlated refusal, unchanged source and target bytes, no branch and no leaked lock.

## 2. Align the replacement target

- [ ] 2.1 Pass the optional target through `writer/types/story.ts`, `writer/lib/story.ts`, `story-prompt-builder.ts` and `executeChat`. In `tests/writer/lib/chat_resend_test.ts` use a real named fragment and dynamic provider, record chapter-aware hooks and inspect provider messages, persisted chapter and usage for gaps, an empty predecessor and a trailing empty target. Expect identical N throughout.
- [ ] 2.2 Extend `tests/writer/routes/chat_test.ts` and `ws_test.ts` from reaching a provider to successful first sends on missing and empty directories and an initialized empty first chapter. Verify chapter 1, first-round context, transport completion and no replacement journal for a missing target. Confirm ordinary send and continue target behavior in `story_test.ts`.

## 3. Integration checks

- [ ] 3.1 Run `bun test --no-env-file --isolate ./tests/writer/routes/story_mutation_test.ts ./tests/writer/routes/chat_test.ts ./tests/writer/routes/ws_test.ts ./tests/writer/routes/reader_only_test.ts ./tests/writer/lib/chat_resend_test.ts ./tests/writer/lib/story_test.ts` and `bun run typecheck`; expect pass.
- [ ] 3.2 Run `bun run fmt` and `bun run lint` per core implementation rules; expect no lint errors and keep changes scoped.
