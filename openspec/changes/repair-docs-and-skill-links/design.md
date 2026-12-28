# Design

## Context

A check of all relative links and anchors in the tracked Markdown files, and of links to the documentation site, found five broken ones in the skill. The link to `openspec/AGENTS.md` is an absolute GitHub URL. Two more hits are no errors: the link to `docs/plugin-system.md` in `CHANGELOG.md` belongs to an old release, and `...` in `docs/contributing/screenshot-recipes.md` is a placeholder.

## Goals / Non-Goals

**Goals:** every link of the skill and of `docs/` leads somewhere, and the corrected statements match the code.

**Non-Goals:**

- Entries of released versions in `CHANGELOG.md`.
- Main specs that still name old documentation paths.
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

### 映像檔

Replace 映像 with 映像檔 wherever 檔 does not follow: `README.md` (1), `docs/contributing/cli-scripts.md` (2), `docs/contributing/overview.md` (3), `docs/self-host/configuration.md` (1), `docs/self-host/helm.md` (1), `docs/self-host/installation.md` (1).

### `CHANGELOG.md`

Add at the end of `## [Unreleased]`, after the present entries under "Changed":

```markdown
### Fixed

- **Saving no longer reports an error after a successful write.** When a lore passage or the prompt template belonged to another user ID, as can happen on OpenShift, the server saved the text and then answered with an error because it could not change the file's permissions. It now logs a warning if the file is not writable for the group.
- **Lore requests for a directory get a clear answer.** Reading or deleting a path that is a directory returns 404, and saving over one returns 409, instead of 500.
- **The settings of one plugin no longer show errors of another.** Opening another plugin right after an edit could validate the wrong plugin or block its save button. The template editor no longer requests a preview after it is closed.
- **The quick start works with rootless Podman.** The `podman run` command in the README now creates the story directory and maps your user ID, so the server can write to it.
- **`scripts/serve.sh` runs from any checkout.** It no longer expects the project in `~/repos/HeartReverie`, and it respects `PORT`, `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` from your shell.
```

## Review

Human-reviewed: the Chinese sentences above and the changelog. The implementing agent checks the changed Chinese sentences against the skills `writing-style-guideline` and `chinese-content-writing-guideline`.

## Risks / Trade-offs

- [A fix of the batch changes before it is merged] → compare each changelog entry with the merged code before the commit.
