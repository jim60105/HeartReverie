# Tasks

Run commands from the core repository root in an isolated checkout. Use temporary synthetic data, stub every upstream request and keep real configuration, stories and sibling repositories out of the checks.

## 1. Establish ownership before moving data

- [ ] 1.1 Implement the journal authority and inventory validation in `writer/lib/resend-journal.ts` as specified in design. Reserve `.hr-resend-v1` in `writer/lib/middleware.ts`. In a new `tests/writer/lib/resend_journal_test.ts` prove a forged record, wrong story, swapped inode, invalid digest, duplicate target, link at each path level, nonregular entry or extra file leaves all originals and external sentinels unchanged.
- [ ] 1.2 Replace recursive cleanup, inference and unchecked renames in `chapter-set-aside.ts`. Add strict usage staging beside `usage.ts` without changing ordinary best-effort helpers. Verify a failed preparation never prunes valid records, moves an unrelated chapter or adopts a legacy directory. Run `bun test --no-env-file --isolate ./tests/writer/lib/resend_journal_test.ts` and expect pass.

## 2. Integrate the commit point

- [ ] 2.0 In `chat_resend_test.ts` inject failure after the first move before handoff, between link and unlink, and on a newly occupied destination. Verify immediate rollback or retained conflict without clobbering the occupant. Restart with a dot-prefixed story and with missing, changed and substituted committed outputs. Verify discovery independent of public listing and preservation of all remaining backups on mismatch.
- [ ] 2.1 Thread transaction ownership through `chat-shared.ts`, `chat-types.ts`, `chat-chapter-io.ts`, `chat-stream.ts`, `chat-stream-and-persist.ts` and `chat-chapter-finalize.ts`. Test a sync, close or publication failure before commit restores all files. Test that post-commit cleanup failure preserves the new chapter and blocks new writes until resolved.
- [ ] 2.2 Replace the private directory expectations and fault seams in `tests/writer/lib/chat_resend_test.ts`. Inject process loss after each durable transition, including each move, restore and cleanup step. Restart recovery twice and compare original or committed chapter, status, diff and usage bytes. Verify no duplicate dispatch and no unsafe cleanup.
- [ ] 2.3 Keep the pre-listen reader-only guard in `writer/server.ts`. Extend `tests/writer/server_test.ts` with an owned interrupted transaction alongside legacy leftovers and a second recoverable story. Verify writable startup isolates conflicts and reader-only startup leaves the tree unchanged. Document the protected directory, backups and manual conflict handling in `docs/author/writer-ui.md` and correct the resend lifecycle in `AGENTS.md`.

## 3. Integration checks

- [ ] 3.1 Run `bun test --no-env-file --isolate ./tests/writer/lib/chat_resend_test.ts ./tests/writer/lib/resend_journal_test.ts ./tests/writer/lib/chat_chapter_finalize_test.ts ./tests/writer/server_test.ts` and `bun run typecheck`; expect all to pass.
- [ ] 3.2 Run `bun run fmt` and `bun run lint` per core implementation rules; expect no lint errors and keep changes scoped.
