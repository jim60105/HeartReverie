# Design

## Context

Files that mention Deno, with the number of matching lines:

- `.agents/skills/heartreverie-create-plugin/SKILL.md` (2)
- `.agents/skills/heartreverie-create-plugin/references/hook-api.md` (2)
- `AGENTS.md` (18)
- `docs/author/prompt-template.md` (2)
- `docs/contributing/ci-cross-repo-trigger.md` (6)
- `docs/contributing/cli-scripts.md` (5)
- `docs/contributing/overview.md` (2)
- `docs/contributing/screenshot-recipes.md` (1)
- `docs/plugin-dev/action-buttons.md` (1)
- `docs/plugin-dev/discovery-and-loading.md` (1)
- `docs/plugin-dev/hook-inspector.md` (2)
- `docs/plugin-dev/hooks.md` (1)
- `docs/self-host/installation.md` (4)

## Goals / Non-Goals

**Goals:** every command in these files works on the switched repository.

**Non-Goals:** `CHANGELOG.md` entries of released versions, `openspec/`, new documentation pages, formatter and linter commands (still `deno fmt` and `deno lint` until the Biome change), and the workspace-level `AGENTS.md`, which is outside this repository.

## Decisions

### Replacements

| Old | New |
| --- | --- |
| "Deno" as the backend runtime or prerequisite | Bun 1.4.4 or later, with a link to `https://bun.sh/` |
| `deno task <name>` | `bun run <name>`, after `bun install` |
| `deno test ... tests/plugins/` | `bun test --no-env-file --isolate ./tests/plugins` |
| `Deno.readTextFile`, `Deno.realPath`, `Deno.errors.NotFound` in explanations | `fs.readFile`, `fs.realpath`, error code `ENOENT` |
| permission flags in `AGENTS.md` | delete; Bun has none |
| `podman exec heartreverie deno task introspect:hooks` | `podman exec heartreverie bun run introspect:hooks` |

Pages under `docs/` stay in Traditional Chinese, with full-width punctuation. `AGENTS.md` and the skills stay in English.

### Plugin migration section

Add to `docs/plugin-dev/discovery-and-loading.md` a section with these facts, and link it from the `heartreverie-create-plugin` skill:

- The `Deno` global is not available. Use `node:fs/promises`, `node:path` and `process.env`.
- `jsr:` and `npm:` specifiers resolve to installed packages only: first from the plugin's own `node_modules`, then from the core. The version in the specifier is ignored.
- A plugin with other dependencies ships a `package.json` and is installed with `bun install` in its directory.
- `entry.isFile` and `stat.isFile` are methods in `node:fs`.

### Human review

A maintainer reads the changed pages and checks that the commands were run, that the Chinese reads naturally with Taiwan terminology, and that the plugin section matches the behaviour of `writer/runtime/legacy-specifiers.ts`. This is a judgement and has no automated check.

## Risks / Trade-offs

- [A stale command survives] → the grep in task 2.1.
