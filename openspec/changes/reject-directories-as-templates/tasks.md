# Tasks

Start after `fix-foreign-file-and-directory-errors` is on `master`. Run commands from the repository root of the worktree. Commit with Conventional Commit messages (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and do not run `scripts/podman-build-run.sh`.

## 1. Regression test

- [x] 1.1 Apply the part of the patch in `design.md` for `tests/writer/routes/templates_test.ts`. Verify that `bun test --no-env-file --isolate ./tests/writer/routes/templates_test.ts` fails in the step "a directory is no template" with 500 instead of 404.

## 2. Server

- [x] 2.1 Apply the rest of the patch to `writer/lib/path-safety.ts`, `writer/routes/templates-read.ts` and `writer/routes/templates-write.ts`. Verify that the command of 1.1 passes.

## 3. Acceptance

- [x] 3.1 `bun run typecheck`, `bun run lint`, `bun run fmt:check` and `bun run test:backend` pass.
- [x] 3.2 Build an image with `podman build -t f1-tpl:latest .` and run the container check of `design.md` with `IMG=f1-tpl:latest`. The output is the expected one. Remove the image and `$T`.

## Workflow follow-up

- `repair-docs-and-skill-links` adds the changelog entry.
