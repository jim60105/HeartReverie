# Design

## Context

A check of all relative links and anchors in the tracked Markdown files, and of links to the documentation site, found five broken ones in the skill. The link to `openspec/AGENTS.md` is an absolute GitHub URL. Two more hits are no errors: the link to `docs/plugin-system.md` in `CHANGELOG.md` belongs to an old release, and `...` in `docs/contributing/screenshot-recipes.md` is a placeholder.

## Goals / Non-Goals

**Goals:** every link of the skill and of `docs/` leads somewhere, and the corrected statements match the code.

**Non-Goals:**

- Entries of released versions in `CHANGELOG.md`.
- Main specs that still name old documentation paths. `correct-moved-names-in-specs` corrects them.
- Names of a command or an option in the quick start apart from `--userns`.
- Other wording on the pages, `showcase.toml`, and the plugin repository.

## Decisions

### Links

Replace the whole Markdown link; keep the sentence around it.

| File | New link |
| --- | --- |
| `.agents/skills/heartreverie-create-plugin/SKILL.md` | ``[`docs/plugin-dev/action-buttons.md`](../../../docs/plugin-dev/action-buttons.md)`` |
| `.agents/skills/heartreverie-create-plugin/references/hook-api.md` | ``[`docs/plugin-dev/action-buttons.md`](../../../../docs/plugin-dev/action-buttons.md)`` |
| `.agents/skills/heartreverie-create-plugin/references/manifest-schema.md` | the same as in `hook-api.md` |

In `references/hook-api.md`, insert the heading `## Security Notes` and a blank line between the `---` that follows the link above and the list that begins with "**Module path containment**". In `references/manifest-schema.md`, insert `## Security Constraints` and a blank line before `### Name Validation`.

In the comment in `writer/routes/templates-path.ts`, replace `docs/plugin-system/overview.md and docs/prompt-template/overview.md` with `docs/plugin-dev/prompt-fragments.md`, which shows this notation.

### `docs/contributing/openspec.md`

In the tree, replace the line of `AGENTS.md` with:

```
├── config.yaml              # OpenSpec 設定
```

Replace the sentence that links to `openspec/AGENTS.md`, and its link definition, with:

```markdown
各步驟的詳細做法寫在儲存庫的 [`.github/skills/`][openspec-skills]。

[openspec-skills]: https://github.com/jim60105/HeartReverie/tree/master/.github/skills
```

The definition stays at the end of the file beside `[project]`.

### `AGENTS.md`

In "Per-Story LLM Settings", the default of `reasoningEffort` becomes `"medium"`. The list of the seven values stays.

### Plugin tree in `docs/plugin-dev/overview.md`

Replace the part that begins with `plugins/` with:

```
plugins/                       ← 內建 plugin 目錄
├── _shared/
│   ├── dom.js                 ← 前端模組共用的 DOM 工具
│   └── utils.js               ← 前端模組共用工具
├── context-compaction/
│   ├── plugin.json
│   ├── handler.ts
│   ├── compactor.ts
│   ├── config.ts
│   ├── extractor.ts
│   └── chapter-summary-instruction.md
├── response-notify/
│   ├── plugin.json
│   └── frontend.js
├── thinking/
│   ├── plugin.json
│   ├── handler.ts
│   ├── frontend.js
│   └── think-before-reply.md
└── ...（共 8 個 plugin）
```

The sentence below it lists ten aspects but announces six, and one of them (`registerRoutes`) is no manifest field. It becomes:

> Plugin 可以透過以下方式與伺服器互動：

### User mapping with Docker and with Podman as root

The image runs as UID 1000 with GID 0. Without `--userns`, a `playground/` that belongs to root or to another UID is not writable, and the server stops with `EACCES … mkdir '/app/playground/_plugins'`. Checked in rootless Podman: with `--user "$(id -u):0"` the server starts for directories of UID 0, 1000 and 1001, and new files belong to the user. The texts stay as short as before.

These texts exist after `fix-local-run-commands`. The sentence in `README.md` is the one on its branch, which differs from its design.

| File | Before | After |
| --- | --- | --- |
| `README.md` | 以 root 執行 Podman 或使用 Docker 時，請移除這一行。 | 以 root 執行 Podman 或使用 Docker 時，請改用 `--user "$(id -u):0"`。 |
| `docs/getting-started/first-deploy.md`, `docs/self-host/configuration.md`, `docs/self-host/installation.md` | 以 root 執行 Podman 或使用 Docker 時，請移除這項參數。 | 以 root 執行 Podman 或使用 Docker 時，請改用 `--user "$(id -u):0"`。 |
| `AGENTS.md` | `# Run (drop --userns for rootful Podman or Docker; rootless Podman needs it to write to the mount)` | `# Run (with rootful Podman or Docker, replace --userns with --user "$(id -u):0"; the container cannot write to the mount otherwise)` |

### 映像檔

Replace 映像 with 映像檔 wherever 檔 does not follow: `README.md` (1), `docs/contributing/cli-scripts.md` (2), `docs/contributing/overview.md` (3), `docs/self-host/configuration.md` (1), `docs/self-host/helm.md` (1), `docs/self-host/installation.md` (1).

Replace 鏡像 with 映像檔 in `docs/getting-started/first-deploy.md` (3).

### `CHANGELOG.md`

Add at the end of `## [Unreleased]`, after its present entries:

```markdown
### Fixed

- **Saving no longer reports an error after a successful write.** When a lore passage or the prompt template belonged to another user ID, as can happen on OpenShift, the server saved the text and then answered with an error because it could not change the file's permissions. It now logs a warning when it cannot set the permissions to 664.
- **Lore requests for a directory get a clear answer.** Reading or deleting a path that is a directory returns 404, and saving over one returns 409, instead of 500. The template editor gets the same answers.
- **The settings of two plugins no longer mix.** When you opened another plugin before the settings of the first had arrived, the page could show the settings of the first and save them for the second. An edit just before the switch could validate the wrong plugin or block its save button. The template editor no longer requests a preview after it is closed.
- **The quick start works with rootless Podman.** The `podman run` command in the README now creates the story directory and maps your user ID, so the server can write to it.
- **`scripts/serve.sh` runs from any checkout.** It no longer expects the project in `~/repos/HeartReverie`, and it respects `PORT`, `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` from your shell.

### Security

- **Clients without the passphrase can no longer block the WebSocket.** Every plain request to `/api/ws` took one of the 256 connections for good, and silent connections held theirs for 30 seconds. Now only open connections count, and one that has not authenticated makes room for a new one. The server also accepts WebSocket messages of at most 1 MiB, and disconnects clients that do not read its answers, so such connections need far less memory.
```

## Review

Human-reviewed: the Chinese sentences above and the changelog. The implementing agent checks the changed Chinese sentences against the skills `writing-style-guideline` and `chinese-content-writing-guideline`.

## Risks / Trade-offs

- [Rootless Docker maps `"$(id -u)"` to another host ID, so the directory can stay unwritable there] → untested, and no worse than today's advice.
- [A fix of the batch changes before it is merged] → compare each changelog entry with the merged code before the commit.
