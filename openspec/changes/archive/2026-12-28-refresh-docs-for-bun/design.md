# Design

## Context

Files that mention Deno, with the number of matching lines:

- `.agents/skills/heartreverie-create-plugin/SKILL.md` (2)
- `.agents/skills/heartreverie-create-plugin/references/hook-api.md` (2)
- `AGENTS.md` (20)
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

These files do not mention Deno, but the switch made them incomplete. They tell readers to load `HeartReverie_Plugins` without installing its packages; `cost-tracker` then does not load, and `sd-webui-image-gen` cannot convert images:

- `docs/getting-started/first-deploy.md`
- `docs/plugin-dev/external-plugins.md`
- `docs/self-host/configuration.md`

`scripts/serve.sh` changes to `$HOME/repos/HeartReverie` and sets `PLUGIN_DIR` itself. In a clone at any other place it fails, and it ignores a `PLUGIN_DIR` from the caller. `docs/self-host/installation.md` and `docs/plugin-dev/external-plugins.md` told readers to use it.

`README.md` is a container-only quick start for end users. It does not mention Deno and stays as it is.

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
| `./scripts/serve.sh` in pages for readers with their own clone | `bun run start`, which works in every directory and respects `PLUGIN_DIR` |
| permission flags | delete; Bun has none |
| `podman exec heartreverie deno task introspect:hooks` | `podman exec heartreverie bun run introspect:hooks` |

Deno remains a prerequisite for `bun run fmt` and `bun run lint` only. The pages that list prerequisites say so.

`AGENTS.md` also names files that do not exist, for example `writer/routes/config.ts` and `docs/plugin-system/`. Correct them together with the project tree.

### Plugin packages

The pages that mount or load `HeartReverie_Plugins` get an installation step. The container page runs `bun install` through the Bun image, so that its readers need neither Bun nor a matching host platform: `sharp` is a native package. It also names the published plugin image, which contains the packages.

The page also mounts the plugins' `system.md`, as the published plugin image does.

### Container run commands

Every `podman run` command for the engine in the changed files gets `mkdir -p playground` and `--userns=keep-id:uid=1000,gid=1000`. Podman does not create a missing mount source. Without the option, rootless Podman does not let the container write to the mounted `playground/`, and the server exits at startup. The Deno image behaved the same. `README.md` has the same command and stays unchanged, because it is outside this change; the maintainer decides about it.

Pages under `docs/` stay in Traditional Chinese, with full-width punctuation. `AGENTS.md` and the skills stay in English.

### Plugin migration section

Add to `docs/plugin-dev/discovery-and-loading.md` a section with these facts, and link it from the `heartreverie-create-plugin` skill:

- The `Deno` global is not available. Use `node:fs/promises`, `node:path` and `process.env`.
- `jsr:` and `npm:` specifiers resolve to installed packages only: first from the plugin's location, then from the core. The version in the specifier is ignored.
- Bare names resolve only from the plugin's location, that is, from `node_modules` in the plugin's directory or in a directory above it. In the container `/app` is above `/app/external-plugins`, so a plugin there also finds the core's packages. The same plugin fails outside `/app`, so authors must not rely on it.
- `https:` imports do not load.
- The core downloads no package and guarantees none. A plugin that imports packages ships a `package.json` and is installed with `bun install` in its directory or in a directory above it. JSR packages also need an `.npmrc` with the JSR registry, next to that `package.json`.
- `entry.isFile` and `stat.isFile` are methods in `node:fs`. Used as properties they are always true and raise no error.
- A server that starts cleanly does not prove that a plugin is compatible: a `Deno.*` call may sit in a handler that runs later, or in a `try` block whose `catch` uses a default. Searching the source is therefore the first check.
- Bun's `fetch` ends a request that receives no data for some minutes; Deno's does not. A plugin that calls a slow service sets `timeout: false` and its own time limit.
- `c.env.remoteAddr` holds only `hostname`.

The section contains one complete example plugin and a table of replacements for `Deno.*`, with the rows of the changelog.

### Review

No human reviews this change while it is implemented. The implementing agent runs the changed commands, compares the plugin section with the behaviour of `writer/runtime/legacy-specifiers.ts`, and checks the Chinese against the skills `writing-style-guideline` and `chinese-content-writing-guideline`. A second agent reviews the result.

Whether the Chinese reads naturally to a Taiwanese reader is a judgement that this review cannot replace. The maintainer reads the changed pages before the push; `tasks.md` lists that step under "Workflow follow-up".

## Risks / Trade-offs

- [A stale command survives] → the grep in task 2.1.
