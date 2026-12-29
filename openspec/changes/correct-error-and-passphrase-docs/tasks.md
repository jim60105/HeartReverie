# Tasks

Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`. Send no request to an LLM provider; the tests replace `fetch`. Keep temporary files in an empty directory of your own outside the repository. A new worktree needs `bun install --frozen-lockfile` first.

The code is in `design.md` as patches. Define this function in the shell and apply a patch with `patch_from "<name>" | git apply --3way`, which also stages the files. If a patch does not apply because the surrounding lines have moved, make the same edit by hand.

```bash
patch_from() {
  awk -v s="### Patch: $1" '$0==s{f=1;next} !p&&/^#/{f=0} f&&/^````diff$/{p=1;next} /^````$/{p=0} p' \
    openspec/changes/correct-error-and-passphrase-docs/design.md
}
```

## 1. Texts

- [ ] 1.1 Apply the patch `docs`. It edits `.env.example`, `CHANGELOG.md` and, directly in the main spec, the `## Purpose` of `openspec/specs/passphrase-gate/spec.md`. Verify that `grep -rniE "open access|optional passphrase" .env.example README.md docs AGENTS.md openspec/specs` prints nothing.
- [ ] 1.2 Compare the new entries below `[Unreleased]` with the merged changes, and correct an entry when the implementation of a change differs from its design. Verify that the entries name `/chat/resend`, `settings/set-aside`, the eight filters, the refused template name `process` and `/api/themes`.

## 2. Existing behaviour

- [ ] 2.1 Verify that `bun test --no-env-file --isolate tests/writer/routes/chat_test.ts tests/writer/lib/chat_error_translate_test.ts` passes without a change to code or tests: these tests cover both scenarios of the requirement "Error details in responses".

## 3. Acceptance

- [ ] 3.1 `openspec validate correct-error-and-passphrase-docs --strict` passes, and `git diff --stat` against the base lists no file below `writer/`, `reader-src/` or `tests/`.
