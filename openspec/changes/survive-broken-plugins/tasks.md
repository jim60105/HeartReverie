# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/survive-broken-plugins/design.md
}
```

## 1. Regression tests

- [x] 1.1 Apply the patch `tests`. Run `bun test --no-env-file --isolate tests/writer/lib/plugin-manager_wrong-types_test.ts tests/writer/routes/plugin_route_failure_test.ts`. Verify that "a manifest field of a wrong type refuses only its plugin" and "a plugin whose registerRoutes() fails does not stop the server" fail, and that "null in an optional manifest field counts as absent" passes.

## 2. Code

- [x] 2.1 Apply the patch `code`. Verify that the command of 1.1 passes 3 tests.

## 3. Documentation

- [x] 3.1 Apply the patch `docs`.
- [x] 3.2 Add to `CHANGELOG.md`, at the end of `### Changed` below `## [Unreleased]`:

  ```markdown
  - **BREAKING: a plugin with a wrong type in its manifest is refused.** `backendModule` and `frontendModule` have to be strings. `promptFragments` and `parameters` have to be lists of objects, with a string `name` for each parameter and only strings as `file` and `variable` of a fragment. If one of your own plugins no longer loads, the log names its directory and the field.
  ```

  and at the end of `### Fixed` below `## [Unreleased]`:

  ```markdown
  - **A broken plugin no longer keeps the server from starting.** A wrong field in `plugin.json` or an error while the plugin registers its routes used to end the start. Now the server refuses that plugin, or disables only its routes, says so in the log and starts with everything else. When it refuses an external plugin, a built-in one of the same name stays loaded.
  ```

## 4. Acceptance

- [x] 4.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
