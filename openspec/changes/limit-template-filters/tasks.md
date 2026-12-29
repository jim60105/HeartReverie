# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/limit-template-filters/design.md
}
```

## 1. Regression tests

- [x] 1.1 Apply the patch `tests`. Verify that `bun test --no-env-file --isolate tests/writer/lib/template_test.ts tests/writer/lib/template-lint_test.ts` fails in both files (`template_test.ts` does not load, because `TEMPLATE_FILTERS` does not exist yet), and that `cd reader-src && bun --bun x --no-install vitest run cm-vento-complete` fails in the test "offers exactly the allowed filters after `|>`".

## 2. Code and documentation

- [x] 2.1 Apply the patch `code`. Verify that both commands of 1.1 and `bun run check:vento-helpers` pass.
- [x] 2.2 Remove `"trimEnd"` from `TEMPLATE_STRING_METHODS` in `reader-src/src/lib/template.ts` only, verify that `bun run check:vento-helpers` exits with status 1 and prints both lists, and put it back.
- [x] 2.3 Apply the patch `docs`. Verify that `grep -rn "|>" system.md plugins --include=*.md` prints nothing, so the shipped templates use no filter.
- [x] 2.4 Replace the body of `isVariableName` in `writer/lib/template.ts` by `return true;`, verify that `bun test --no-env-file --isolate tests/writer/lib/template_test.ts` fails in the steps "rejects a name that cannot be a variable, in every place for one", "rejects every own or inherited name of the global object" and "rejects a global that appears after Vento has loaded", and restore it. The step "allows an if with a constant, which switches a block on or off" fails as well, because it checks a refused name too, and so does "allows break and continue, which are tags of a loop". Remove the line `ventoEnv.use(loopsSkipFunctions);`, verify that the step "a loop does not call a function that the data contains" fails, and restore it.
- [x] 2.5 In `validateTemplate()`, remove a `-` after a space as well (`match[1]!.trim().replace(/^-/, "")`), verify that the step "rejects a dash that Vento would not treat as a trim marker" fails, and restore it. Remove the condition for `echo` from `isVariableName`, verify that the test "sees every tag that Vento compiles" fails, and restore it.
- [x] 2.6 In `lintTemplate()`, remove the line `if (sstiErrors.length > 0) return diagnostics;`, verify that the test "compiles only a source that passes the check" in `tests/writer/lib/template-lint_test.ts` fails, and restore it. Verify that `grep -rnE "\.compile\(|runString\(" writer plugins` shows no other call that a text can reach without `validateTemplate()`, except the built-in `system.md`.

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check`, `bun run test:backend`, `bun run test:frontend` and `bun run build:reader` pass.
