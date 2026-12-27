# Tasks

Follow `design.md`. Run commands from the core repository root. Start only when `openspec list` shows no other active change in this repository.

## 1. Configuration

- [ ] 1.1 Add `biome.json`, the pinned dependency and the three scripts; delete `deno.json`; update the two workflows, `AGENTS.md` ("Before finalizing a change", "Scope", "Vue gap", "Suppression hygiene") and `docs/contributing/overview.md`. Verify with `bun install --frozen-lockfile` and that `git grep -niE '\bdeno (fmt|lint|task)|setup-deno' -- ':!openspec' ':!CHANGELOG.md'` prints nothing.

## 2. Source

- [ ] 2.1 Run `bun run fmt` and commit only its output, then add the hash to `.git-blame-ignore-revs`. Verify that `bun run fmt:check` exits 0 and `git status --short` is empty after running `bun run fmt` again.
- [ ] 2.2 Resolve every lint error and convert the suppressions. Verify that `bun run lint` exits 0 and `git grep -n 'deno-lint-ignore' -- ':!openspec'` prints nothing.

## 3. Integration

- [ ] 3.1 Run `bun run typecheck && bun run build:reader && bun run test:coverage`. All pass and the gate stays at 85.
- [ ] 3.2 Confirm scope: `git diff --name-only <base>..HEAD -- '*.vue' playground themes docs/index.html` prints nothing, where `<base>` is the commit before this change.

## Workflow follow-up

- Apply the wording review from `design.md` when archiving.
