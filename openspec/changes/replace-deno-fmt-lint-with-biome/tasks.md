# Tasks

Follow `design.md`. Run commands from the core repository root. Start only when `openspec list` shows no other active change in this repository.

## 1. Configuration

- [ ] 1.1 Add `biome.json`, the pinned dependency and the three scripts; delete `deno.json`; update the three workflows, `AGENTS.md`, `docs/contributing/overview.md`, `docs/contributing/ci-cross-repo-trigger.md` and the Unreleased section of `CHANGELOG.md`. Verify with `bun install --frozen-lockfile`, and read every hit of `git grep -niw deno -- ':!openspec'` one by one: only migration notes, the rule against the `Deno` global, template-injection payloads and changelog history remain.
- [ ] 1.2 Rewrite the Purposes of `openspec/specs/code-style-tooling/spec.md` and `openspec/specs/vue-frontend-tests/spec.md`. Verify that no Purpose in `openspec/specs/` names Deno.
- [ ] 1.3 Compare the files that Biome formats and lints with those of `deno fmt` and `deno lint` at the base commit. Verify that they differ only in `biome.json`, `deno.json` and, for formatting, the YAML files under `.github/`.

## 2. Source

- [ ] 2.1 Run `bun run fmt` until it changes nothing and commit only its output, then add the hash to `.git-blame-ignore-revs`. Verify that `bun run fmt:check` exits 0, that a clean clone of the configuration commit gives the same tree, and that syntax trees, comments and parsed YAML, JSON and CSS are the same before and after.
- [ ] 2.2 Resolve every lint error and convert the suppressions. Verify that `bun run lint` exits 0 without an unused suppression and that `git grep -n 'deno-lint-ignore' -- ':!openspec'` prints nothing.

## 3. Integration

- [ ] 3.1 Run `bun run typecheck && bun run check:vento-helpers && bun run build:reader && bun run test:coverage`. All pass and the gate stays at 85.
- [ ] 3.2 Confirm scope: `git diff --name-only <base>..HEAD -- '*.vue' playground themes docs/index.html helm/heart-reverie/templates` prints nothing, where `<base>` is the commit before this change.
- [ ] 3.3 In clean clones without Deno on the `PATH`, run every package script that the CI, release and publish workflows use, for the core and the plugin repository.
- [ ] 3.4 Run the core and plugin images: all plugins load, a chat works, and the page shows no console error.
