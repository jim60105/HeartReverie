# Tasks

Run commands from the core repository root. Use temporary synthetic stories only.

## 1. Accept and settle a rebuilt status file

- [x] 1.1 In `tests/writer/lib/chat_resend_test.ts`, add cases in which a `prompt-assembly` handler writes `current-status.yaml` by rename: a completed resend, a provider failure, an abort, and a story without a previous status file. Expect the rebuilt file after completion and the exact previous files after failure, with a following resend accepted. Verify that the cases fail with `Story recovery required` before the fix.
- [x] 1.2 In `writer/lib/chapter-set-aside.ts`, implement the tolerated entry in `inventory()` and its removal in `restore()` as described in design.md. Verify that the cases from 1.1 pass.
- [x] 1.3 In `tests/writer/lib/resend_journal_test.ts`, replace the `foreign status` conflict with a successful recovery at restart. Add a symbolic link, a directory and a file with two hard links at the status path, and a foreign `002-state.yaml`; expect each to block with all evidence unchanged.
- [x] 1.4 Extend the interruption test in `chat_resend_test.ts` with a rebuilt status file. Stop at every file operation of the rollback and verify that a restart restores the story from before the resend.
- [x] 1.5 Add the fix to `CHANGELOG.md` under `[Unreleased]`, including that blocked stories recover at the next start. Verify that the entry describes only tested behaviour.

## 2. Integration checks

- [x] 2.1 Run a resend against the real `state` plugin replay from the sibling repository in a scratch directory, for stories with one and two chapters. Verify that completion and rollback both succeed.
- [x] 2.2 Run `bun run test:backend`, `bun run typecheck`, `bun run fmt:check` and `bun run lint`; expect no failures.
