# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/pass-only-container-paths/design.md
}
```

## 1. Tests and harness

- [x] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate ./scripts/__tests__/shell-scripts_test.ts` fails only in "podman-build-run.sh replaces the absolute host paths of .env".
- [x] 1.2 Do not commit before this task is done. Verify that `bun test --no-env-file --isolate ./tests/writer/lib/harness_test.ts` passes. Copy `tests/_support/harness.ts` to `$T`, restore the old file with `git checkout -- tests/_support/harness.ts`, verify that only "temporary directories are removed after the tests of a file" and "the removal of temporary directories spares everything else" fail, and copy the new file back. Do not use `git stash`, because all worktrees share it.
- [x] 1.3 Verify that `mkdir "$T/tmp" && TMPDIR="$T/tmp" bun run test:backend` leaves `$T/tmp` empty. One test fails until 2.1.
- [x] 1.4 In `reader-src/src/composables/useAuth.ts`, change the address `/api/auth/verify`, verify that `cd reader-src && bun --bun x --no-install vitest run useAuth` fails in "verify() asks the server with the passphrase in the header", and undo the change.

## 2. Script

- [x] 2.1 Apply the patch `code`. Verify that the command of 1.1 passes and that `bash -n scripts/podman-build-run.sh` succeeds. Do not run the script itself.

## 3. Changelog

- [x] 3.1 Apply the patch `changelog`. Verify that every changed entry describes what the archived changes of this batch really do, and correct an entry that does not. Verify that `git diff CHANGELOG.md` shows changes only in the section `[Unreleased]`.

## 4. Acceptance

- [x] 4.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend` and `bun run test:frontend` pass.
