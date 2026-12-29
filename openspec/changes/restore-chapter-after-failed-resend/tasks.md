# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/restore-chapter-after-failed-resend/design.md
}
```

## 1. Regression tests

- [ ] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate tests/writer/lib/chat_resend_test.ts tests/writer/routes/chat_test.ts tests/writer/routes/ws_test.ts` has three failures, one of them because `writer/lib/chapter-set-aside.ts` does not exist, and that `cd reader-src && bun --bun x --no-install vitest run useChatApi` fails in exactly two tests: "resendMessage sends one request, which replaces the last chapter" and "resendMessage HTTP handles post failure and json fallback load".

## 2. Code and documentation

- [ ] 2.1 Apply the patch `code`. Verify that both commands of 1.1 pass.
- [ ] 2.2 Verify that `grep -rn "deleteLastChapter(" writer --include=*.ts` prints only its definition and the call in `writer/routes/chapters.ts`.
- [ ] 2.3 Verify the recovery at the start with a throwaway directory `$T` outside the repository: create `$T/s/n/_resend/002.md` with the text `old` and `$T/s/n/002.md` with the text `partial`, run `PLAYGROUND_DIR=$T PORT=17999 PASSPHRASE=x timeout 5 bun --no-env-file writer/server.ts`, and check that `$T/s/n` contains only `002.md` with the text `old` and that the output contains "Chapter restored after resend". Repeat it with `HEARTREVERIE_READER_ONLY=1` and check that nothing changes. Do not use port 7860.
- [ ] 2.4 Apply the patch `docs`. Verify that `docs/reference/api.md` lists `/chat/resend`.

## 3. Acceptance

- [ ] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend`, `bun run test:frontend` and `bun run build:reader` pass.
