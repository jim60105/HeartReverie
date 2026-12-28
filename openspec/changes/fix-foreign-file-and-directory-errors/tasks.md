# Tasks

Follow the code in `design.md`. Run commands from the repository root after `bun install --frozen-lockfile`. Commit each group with a Conventional Commit message (`git commit -s`), including its ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and never run `scripts/podman-build-run.sh`.

## 1. File mode

- [x] 1.1 Add `writer/lib/shared-file-mode.ts` and `tests/writer/lib/shared-file-mode_test.ts`. Verify with `bun test --no-env-file --isolate ./tests/writer/lib/shared-file-mode_test.ts`.
- [x] 1.2 Add the step "PUT succeeds on a file whose mode cannot be changed" to `tests/writer/routes/lore_test.ts` and see it fail with 500. Then replace the ten calls. Verify that `grep -rn 'fs\.chmod' writer` lists only `writer/lib/shared-file-mode.ts`, and that `bun test --no-env-file --isolate ./tests/writer` passes.

## 2. Directories

- [ ] 2.1 Add the step "a directory is not a passage" and see it fail. Then add `isDirectoryError`, change the three handlers in `writer/routes/lore.ts`, and replace the three steps in `lore_coverage_test.ts`. Verify that `lore_test.ts` and `lore_coverage_test.ts` pass.

## 3. Acceptance

- [ ] 3.1 `bun run typecheck && bun run build:reader && bun run test:coverage && bun run fmt:check && bun run lint` passes.
- [ ] 3.2 Build `f1-files:new` from this branch and `f1-files:base` from a scratch clone of the base commit, and run the container check from `design.md` with both. Compare the output with the expected one. Afterwards remove both images; `podman ps -a` and `podman volume ls` list no `f1-uid` entry.

## Workflow follow-up

- `raise-lint-severities` starts after this change is merged.
- `repair-docs-and-skill-links` adds the changelog entry for this change.
