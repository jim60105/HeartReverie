# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Keep temporary files in an empty directory of your own outside the repository; the tasks call it `$T`.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply`. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/ship-only-runtime-files/design.md
}
```

## 1. Test for the directory mode

- [ ] 1.1 Apply the patch `test`. Verify that `bun test --no-env-file --isolate ./tests/writer/routes/directory_mode_test.ts` passes. Then replace `mode: 0o775` with `mode: 0o755` in `writer/routes/lore.ts`, verify that the test fails, and run `git checkout -- writer/routes/lore.ts`.

## 2. Image and Git

- [ ] 2.1 Apply the patch `image`. Verify that `git check-ignore .worktrees/x` prints `.worktrees/x`.

## 3. Changelog

- [ ] 3.1 Apply the patch `changelog`. Verify that every entry describes what the archived changes of this batch really do, and correct an entry that does not. Verify that `git diff CHANGELOG.md` shows changes only in the section `[Unreleased]`.

## 4. Acceptance

- [ ] 4.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
- [ ] 4.2 Check the image. The name `hr-runtime-files` belongs to this change only. Run each `podman` command that stops or removes something as a command of its own.

  ```bash
  mkdir -p "$T/pg"
  podman build --layers=false -t hr-runtime-files:check .
  podman run -d --name hr-runtime-files --userns=keep-id:uid=1000,gid=1000 \
    -p 127.0.0.1:18961:8080 -e PASSPHRASE=p -v "$T/pg:/app/playground:z" hr-runtime-files:check
  sleep 3
  podman exec hr-runtime-files ls /app/scripts
  podman exec hr-runtime-files bun run introspect:hooks | head -5
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18961/
  curl -s -o /dev/null -w '%{http_code}\n' -H 'x-passphrase: p' http://127.0.0.1:18961/api/plugins
  ```

  `ls` prints only `introspect-hooks.ts`, the report is JSON, and both requests answer 200. Then clean up:

  ```bash
  podman stop hr-runtime-files
  ```

  ```bash
  podman rm hr-runtime-files
  ```

  ```bash
  podman rmi hr-runtime-files:check
  ```
