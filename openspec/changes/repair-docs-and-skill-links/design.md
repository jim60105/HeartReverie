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

The image runs as UID 1000 with GID 0. Without `--userns`, a `playground/` that belongs to root or to another UID is not writable, unless group 0 may write it, and the server stops with `EACCES … mkdir '/app/playground/_plugins'`. Checked in rootless Podman: with `--user "$(id -u):0"` the server starts for directories of UID 0, 1000 and 1001, and new files belong to the user. The texts stay as short as before.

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

Add at the end of `## [Unreleased]`, after its present entries. The text was compared with the merged changes, and with 0.14.0 for what happened before:

- In 0.14.0, saving a lore passage or the prompt template that another UID owns answers 500 and leaves an empty file, because Deno sets the mode after it has emptied the file. The later versions on Bun kept the text.
- In 0.14.0, `DELETE` removes an empty directory and answers 204. For other directories it answers 500.
- The entry about settings with a list comes from `cancel-stale-editor-requests`. Checked in a browser with `dialogue-colorize`: before that change a saved colour appeared only after a reload, because `structuredClone` failed on the Vue proxy of the array. Nested objects were not checked.

```markdown
### Fixed

- **Saving works for files that another user ID owns, as long as the server may write them.** When a lore passage or the prompt template had been created under another user ID, as can happen on OpenShift, saving it failed with an error, because only the owner may change the permissions of a file. Version 0.14.0 also left the file empty. The text is now saved, and the server logs a warning if it cannot set the permissions to 664.
- **Lore requests for a directory get a clear answer.** Reading or deleting a path that is a directory returns 404, and saving over one returns 409, instead of 500. Deleting an empty directory no longer removes it. The template editor gets the same answers when it reads or saves a template.
- **The settings of two plugins no longer mix.** When you opened another plugin before the settings of the first had arrived, the page could show the settings of the first and save them for the second. An edit just before the switch could validate the wrong plugin or block the save button of the other one. Edits that you make while a save is running now stay marked as unsaved.
- **Plugin settings that contain a list take effect when you save them.** The reader kept the old settings of such a plugin, for example `dialogue-colorize`, until you reloaded the page.
- **The template editor no longer requests a preview after it is closed.**
- **The quick start works with rootless Podman.** The `podman run` command in the README now creates the story directory and maps your user ID, so the server can write to it.
- **`scripts/serve.sh` runs from any checkout.** It no longer expects the project in `~/repos/HeartReverie`, and it respects `PORT`, `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` from your shell.

### Security

- **Clients without the passphrase can no longer use up the WebSocket connections.** Every plain request to `/api/ws` took one of the connections, 256 by default, until the server was restarted, and silent connections held theirs for 30 seconds. Now only open connections count, and when all are taken, a new connection replaces the oldest one that has not authenticated. The server also closes connections that send a message larger than 1 MiB or leave more than 1 MiB of answers unread, so clients without the passphrase can occupy far less memory.
```

## Review

Human-reviewed: the Chinese sentences above and the changelog. The implementing agent checks the changed Chinese sentences against the skills `writing-style-guideline` and `chinese-content-writing-guideline`.

## Risks / Trade-offs

- [Rootless Docker maps `"$(id -u)"` to another host ID, so the directory can stay unwritable there] → untested, and no worse than today's advice.
- [A fix of the batch changed before it was merged] → compare each changelog entry with the merged code before the commit.
