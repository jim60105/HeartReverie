# AGENTS.md

## Overview

**HeartReverie 浮心夜夢** — An AI-driven interactive fiction engine built around [SillyTavern](https://github.com/SillyTavern/SillyTavern). The system consists of a web reader/writer frontend, a Hono backend running on Bun that drives LLM chat via any OpenAI-compatible API, and a plugin system for extensible prompt assembly and tag processing. Licensed under AGPL-3.0-or-later.

## Project Structure

```
system.md                 # Main Vento prompt template (entry point for LLM system prompt)
scripts/
  serve.sh                # Dev startup script (sets umask 0002, execs bun)
  podman-build-run.sh     # Mandatory container-verification helper (build + run + tail logs)
  coverage.ts             # LCOV merge / summary / gate CLI used by `bun run coverage:*`
  vue-tsc.ts              # Runs vue-tsc on Bun; executed directly by Bun, vue-tsc checks no .vue file and reports success
  introspect-hooks.ts     # Offline plugin-introspection dump
  check-vento-helpers.ts  # Vento helper consistency check
  __tests__/              # Tests for the scripts directory
writer/                   # Backend server (Hono, TypeScript ESM, Bun)
  app.ts                  # Hono app setup: middleware, route registration, static serving
  server.ts               # Server entry: plain HTTP listener startup
  types.ts                # Shared TypeScript interfaces and types
  runtime/                # The only modules that use Bun's own API: HTTP adapter, jsr:/npm: plugin imports; also .env loading
  lib/                    # Backend libraries — many focused modules (see below)
    config.ts             # Environment variable loading and validation
    errors.ts             # RFC 9457 Problem Details helpers
    middleware.ts         # Auth, rate limiting, secure headers
    logger*.ts            # Logger types + console/file sinks
    plugin-manager.ts     # PluginManager: discovery, loading, manifest validation
    plugin-loader*.ts     # Manifest + staging loader (split for testability)
    plugin-validators*.ts # Per-aspect manifest validators (schema, hooks, action-buttons, frontend imports/styles)
    plugin-settings*.ts   # Per-plugin settings persistence + audit + validation helpers
    plugin-strip-tags.ts  # promptStripTags / displayStripTags processing
    plugin-prompt-vars.ts # Collects plugin-contributed prompt variables
    plugin-depends-on-dag.ts # Plugin dependency DAG resolver
    hooks.ts              # HookDispatcher: backend lifecycle hook system (entry point)
    hooks-*.ts            # Stages, register, runner, runner-view, topology, metrics, event-bus, snapshot, pipeline fields
    chat-shared.ts        # Shared chat execution logic (HTTP + WebSocket)
    chat-llm-fetch.ts     # Upstream LLM fetch + attribution headers
    chat-stream*.ts       # Streaming + per-chunk persistence
    chat-chapter-*.ts     # Chapter I/O and finalization helpers
    chat-types.ts         # Shared chat types
    story.ts              # Story/chapter file operations
    story-chapter-io.ts   # Chapter file read/write primitives
    chapter-set-aside.ts  # Keeps the last chapter while a resend replaces it
    story-prompt-builder.ts # buildPromptFromStory()
    story-config.ts       # Per-story LLM config: read/write/validate/resolve + STORY_LLM_CONFIG_KEYS whitelist
    generation-registry.ts # In-memory refcounted registry marking stories with active LLM generation (guards edit/rewind/branch)
    lore.ts               # Lore codex library (passage storage, retrieval, tag system, template variable generation)
    lore-collect.ts / lore-frontmatter.ts / lore-tags.ts # Lore codex sub-modules
    template.ts           # Vento template rendering engine
    template-preview.ts   # Preview-prompt route helper
    template-lint*.ts     # Vento template static checks (catalog, check, top-level wrapper)
    vento-helpers.ts      # Custom Vento filters / globals (introspection-friendly)
    vento-message-tag.ts  # `{{ message }}` tag implementation for multi-message rendering
    introspection-dump.ts # Plugin introspection payload builder
    schema-validator*.ts  # JSON-schema-flavoured validator used by settingsSchema
    settings-diff.ts      # Per-plugin settings diff for the settings UI
    themes.ts             # Theme TOML loader
    usage.ts              # Token usage persistence: _usage.json reader/writer with per-story async lock
    export.ts             # Story export renderers (Markdown/JSON/plain text) + RFC 5987 filename encoding
    path-allowlist.ts / path-safety.ts # Path-traversal-safe helpers (isValidParam, safePath, isPathContained, isValidPluginName)
  routes/                 # Route handlers — split per concern (see below)
    auth.ts               # POST /api/auth — passphrase verification
    branch.ts             # POST /api/stories/:series/:name/branch — fork a story at a chapter
    chapters.ts           # GET/PUT/DELETE chapters — read, edit, rewind chapter content
    chat.ts               # POST chat — LLM streaming proxy (HTTP fallback)
    _debug-hooks.ts       # Dev-only hook-inspector dump (gated by HEARTREVERIE_DEV)
    export.ts             # GET /api/stories/:series/:name/export — bundled story download (md/json/txt)
    images.ts             # GET /api/stories/:series/:story/images/:filename — serves story images
    llm-defaults.ts       # GET /api/llm-defaults — resolved server-side LLM defaults
    lore.ts               # Lore codex API routes (CRUD for passages)
    plugins.ts            # GET plugins — frontend module discovery
    plugin-introspect.ts  # GET /api/plugins/introspect — full plugin metadata (auth-gated)
    plugin-settings.ts    # GET/PUT /api/plugins/:name/settings — per-plugin user settings
    plugin-actions*.ts    # Plugin action button LLM round (path-traversal-safe, optional atomic append) — split into execute / preflight / validation / shared
    prompt.ts             # GET/POST prompt — template preview and file persistence
    stories.ts            # GET stories — series/story listing
    story-config.ts       # GET/PUT /api/:series/:name/config — per-story LLM overrides
    templates.ts          # GET/PUT /api/templates — generic template file read/write
    templates-path.ts     # Template-path parser/resolver (system / plugin-fragment / lore)
    templates-read.ts / templates-write.ts / templates-validate.ts / templates-lore-enum.ts # Templates split routes
    themes.ts             # GET /api/themes — theme list + active theme palette
    usage.ts              # GET /api/stories/:series/:name/usage — token usage records + totals
    ws.ts                 # WebSocket upgrade handler entry point
    ws-auth.ts / ws-chat.ts / ws-connection.ts / ws-error-log.ts / ws-plugin-action.ts / ws-subscribe.ts # WebSocket message handlers split per envelope
reader-src/               # Frontend SPA source (Vue 3, TypeScript, Vite)
  vite.config.ts          # Vite build configuration
  tsconfig.json           # TypeScript configuration
  postcss.config.ts       # PostCSS configuration (Tailwind CSS)
  src/
    main.ts               # Vue app entry point
    App.vue               # Root component
    router/
      index.ts            # Vue Router with HTML5 history mode (exports settingsChildren, toolsChildren)
      isReadingRoute.ts   # Predicate excluding /settings and /tools from "last reading route" tracking
    components/
      AppHeader.vue / MainLayout.vue / Sidebar.vue / ContentArea.vue / ChapterContent.vue
      ChatInput.vue       # Chat message input and submission
      StorySelector.vue   # Series/story selection UI
      PluginActionBar.vue # Renders plugin-contributed action buttons (between UsagePanel and ChatInput)
      PromptEditor.vue / PromptEditorPage.vue / PromptEditorMessageCard.vue / PromptPreview.vue
      TemplateEditorPage.vue / TemplateFileTree.vue / VentoCodeEditor.vue / VentoErrorCard.vue
      LlmSettingsPage.vue / PluginSettingsPage.vue / ThemeSettingsPage.vue
      SchemaField.vue / schema-field-helpers.ts # JSON-schema-driven field renderer (settings UI)
      widgets/            # SchemaField widget set (text, number, range, select, combobox, checkbox, color, tags, multi-select, masked-secret, repeater, object-fieldset, path-picker)
      lore/               # LoreCodexPage / LoreBrowser / LoreEditor
      hook-inspector/     # StageBlock / HandlerRow row components
      HookInspectorPage.vue # /settings/hook-inspector — live hook-dispatch inspector page
      QuickAddPage.vue / ImportCharacterCardPage.vue # /tools/* tools pages
      UsagePanel.vue / PassphraseGate.vue / ToastContainer.vue
      SettingsLayout.vue / ToolsLayout.vue / ToolsMenu.vue
    composables/
      useAuth.ts / useTheme.ts / useNotification.ts / useMediaQuery.ts / useSidebarDrawer.ts / useAutoresize.ts
      useChapterNav.ts / useChapterActions.ts / useChapterEditor.ts
      useChatApi.ts / useWebSocket.ts
      useLastReadingRoute.ts / useLoreApi.ts / useMarkdownRenderer.ts
      usePlugins.ts / usePluginActions.ts
      usePromptEditor.ts / useStorySelector.ts / useStoryExport.ts / useStoryLlmConfig.ts
      useTools.ts / useUsage.ts
    lib/
      api.ts / template-api.ts # Typed REST clients
      event-bus.ts          # Typed plugin event bus (mitt-like)
      hook-inspector.ts     # Hook-inspector state model
      widget-registry.ts    # SchemaField widget registry
      validation-i18n.ts    # JSON-schema validation messages → zh-TW
      cm-vento.ts / cm-vento-complete.ts # CodeMirror Vento highlight + completion
      character-card-parser.ts # SillyTavern V2/V3 PNG tEXt chunk parser → ParsedCharacterCard
      file-utils.ts / lore-filename.ts / markdown-pipeline.ts / plugin-hooks.ts / string-utils.ts / template-parser.ts / template.ts / errors.ts / render-debug.ts
      parsers/
        vento-error-parser.ts  # Vento error parsing
    types/
      character-card.ts / hook-inspector.ts / index.ts
    styles/
      base.css / theme.css
reader-dist/              # Built frontend output (gitignored, run `bun run build:reader`)
plugins/                  # Built-in plugins (manifest-driven) + shared utils
  _shared/
    utils.js              # Shared utilities (escapeHtml) used by frontend modules
  context-compaction/     # Tiered context compaction via inline chapter summaries
  dialogue-colorize/      # Colourise dialogue quote runs via CSS Custom Highlight API (no DOM mutation)
  polish/                 # One-click literary polish rewrite (replace mode, action button)
  reading-progress/       # Single-user, multi-device reading-progress sync (chapter + scroll + text anchor)
  response-notify/        # Toast notification system for backend → frontend messages
  start-hints/            # First-round chapter opening guidance
  thinking/               # Fold <thinking>/<think> tags into collapsible details
  user-message/           # User message lifecycle: wrap, strip from context/display
tests/                    # Backend tests (run by `bun test`)
  _support/               # harness.ts (test registration with steps, temporary directories, child scripts), playground-guard.ts and ws-client.ts
  fixtures/               # Shared test fixtures (plugins, stories, themes)
  writer/
    lib/                  # Backend library tests (*_test.ts)
    routes/               # Backend route handler tests (*_test.ts)
  plugins/                # Plugin tests (context-compaction, user-message, …)
  themes/                 # Theme loader tests
playground/               # Story data directory (series/stories/chapters)
                          # Underscore-prefixed dirs (_lore/, _logs/, _prompts/, _config.json, _usage.json) are system-reserved
openspec/                 # Spec-driven workflow: specs, changes, archives
docs/                     # Documentation site (Traditional Chinese, docsify): getting-started, self-host, author, plugin-dev, reference, contributing
helm/                     # Helm chart for Kubernetes deployment
themes/                   # Built-in theme TOMLs (default, light, dark) + user-provided themes
.agents/                  # Copilot agent skills (e.g., heartreverie-create-plugin)
.github/
  skills/                 # OpenSpec workflow skills (apply / propose / archive / verify / sync / explore / …)
  workflows/              # ci.yaml (fmt-lint, test, coverage), release.yaml, docker-publish-latest.yaml, copilot-setup-steps.yaml
assets/                   # Static assets (images)
```

## Running the Server

```bash
bun install               # Once, and after every change of bun.lock
bun run build:reader      # Builds the frontend into reader-dist/
bun run start             # Starts the plain-HTTP server at http://localhost:8080
```

The runtime is [Bun](https://bun.sh/) 1.4.4 or later.

`./scripts/serve.sh [port]` starts the same server with `umask 0002` and loads the external plugins of `HeartReverie_Plugins` beside the checkout. `PORT`, `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` from the calling environment win over its defaults. The same names in `.env` have no effect here, because the script exports its defaults before the server reads the file.

HeartReverie speaks plain HTTP only. For production, terminate TLS at an upstream reverse proxy or Kubernetes Ingress controller.

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `LLM_API_KEY` | No | — | LLM provider API key (stored in `.env`); omit for keyless local/private providers (Ollama, vLLM, LM Studio) |
| `PASSPHRASE` | Yes | — | API authentication passphrase (stored in `.env`) |
| `HEARTREVERIE_READER_ONLY` | No | — | `1` starts the server in reader-only mode: one guard in `writer/lib/reader-only.ts` refuses every HTTP request except `GET`, `HEAD` and a short list of checks, and every WebSocket message except subscribing and aborting. A new route that only checks something has to be added to that list |
| `PORT` | No | `8080` | Server listen port |
| `LLM_MODEL` | No | `deepseek/deepseek-v4-pro` | LLM model identifier |
| `LLM_API_BASE_URL` | No | `https://openrouter.ai/api/v1` | OpenAI-SDK-style API base URL. The engine appends the transport path (`/responses` or `/chat/completions`); values that are not absolute http(s) URLs, contain a query/fragment, or already name an endpoint fail startup. |
| `LLM_API_MODE` | No | `auto` | Upstream wire protocol: `auto`, `responses`, `chat-completions`. `auto` tries `/responses` first and falls back to `/chat/completions` when the upstream answers 404/405/501 (cached per base URL + model); `continue-last-chapter` always uses Chat Completions under `auto`. Unknown values fall back to `auto` with a warning. |
| `LLM_TEMPERATURE` | No | `0.7` | Sampling temperature |
| `LLM_FREQUENCY_PENALTY` | No | `0` | Frequency penalty |
| `LLM_PRESENCE_PENALTY` | No | `1.5` | Presence penalty |
| `LLM_TOP_K` | No | `20` | Top-K sampling |
| `LLM_TOP_P` | No | `0.8` | Top-P (nucleus) sampling |
| `LLM_REPETITION_PENALTY` | No | `1` | Repetition penalty |
| `LLM_MIN_P` | No | `0` | Min-P sampling |
| `LLM_TOP_A` | No | `1` | Top-A sampling |
| `LLM_MAX_COMPLETION_TOKENS` | No | _unset_ | Optional maximum total completion tokens (reasoning + content). When set, must be a positive safe integer and is sent as `max_completion_tokens` to the upstream LLM. When unset, empty, or invalid, the engine omits `max_completion_tokens` from the upstream request body — the provider's own default applies. |
| `LLM_REASONING_ENABLED` | No | `true` | When true, request reasoning from the upstream LLM. Parsed as boolean. |
| `LLM_REASONING_EFFORT` | No | `medium` | Reasoning effort level: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. |
| `LLM_REASONING_OMIT` | No | `false` | When true, omit the `reasoning` block from upstream requests entirely (escape hatch for strict OpenAI-compatible providers that reject unknown fields). |
| `PLUGIN_DIR` | No | — | External plugin directory (absolute path) |
| `LOG_LEVEL` | No | `info` | Log level: debug, info, warn, error |
| `LOG_FILE` | No | — | Path to JSON Lines log file (enables file logging with rotation) |
| `LLM_LOG_FILE` | No | `playground/_logs/llm.jsonl` | Path to LLM interaction log file (full request/response); empty string disables |
| `PLAYGROUND_DIR` | No | `./playground` | Story data root |
| `READER_DIR` | No | `./reader-dist` | Frontend static files root |
| `THEME_DIR` | No | `./themes/` | Theme directory path (TOML files); default `./themes/` |
| `PROMPT_FILE` | No | `playground/_prompts/system.md` | Custom prompt template file path |

`LLM_API_URL` was removed: if it is still set at startup (non-empty), the server logs an error and exits non-zero before listening. There is no compatibility fallback.

The `.env` file is gitignored. Copy `.env.example` to `.env` and fill in `PASSPHRASE`; set `LLM_API_KEY` only when your LLM provider requires one (cloud providers like OpenRouter do, keyless local providers like Ollama/vLLM/LM Studio do not).

### Theme System

Themes are TOML files in `THEME_DIR` (default `./themes/`). Each file declares an `id` (kebab-case, matching filename stem), `label`, optional `colorScheme` (`"light"` or `"dark"`), optional `backgroundImage` (same-origin path or `data:` URL only), and a `[palette]` table mapping CSS custom-property names (without `--` prefix) to string values. The loader prepends `--` when serving to the frontend. Three built-in themes ship: `default`, `light`, `dark`.

## Container Deployment

The project uses a single `Containerfile` — a multi-stage build on `docker.io/oven/bun:1.4.4-debian`. It installs the packages from `bun.lock`, type-checks and builds the frontend, and copies the application files with the production packages into the final image. The server runs as a non-root user (UID 1000, GID 0). Bun has no permission flags, so the container and that user are the security boundary.

### Build and run the application container

```bash
# Build
podman build -t heartreverie:latest .

# Run (with rootful Podman or Docker, replace --userns with --user "$(id -u):0"; the container may be unable to write to the mount otherwise)
mkdir -p playground
podman run -d --name heartreverie \
  -p 8080:8080 \
  --userns=keep-id:uid=1000,gid=1000 \
  -e LLM_API_KEY=your-api-key \
  -e PASSPHRASE=your-passphrase \
  -v ./playground:/app/playground:z \
  heartreverie:latest
```

## Code Style

### TypeScript — Backend (`writer/`)

- TypeScript ESM modules (`import`/`export`) with `.ts` extensions in import paths
- **Double quotes** for strings
- Semicolons always used
- `async/await` for all asynchronous operations
- Private class fields with `#` prefix
- Strict compiler config: `strict`, `noImplicitAny`, `strictNullChecks`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`
- Import Node.js built-ins with the `node:` prefix (`node:fs/promises`, `node:path`, `node:process`). Never use the `Deno` global; it does not exist
- Use Bun's own API (`Bun.*`, `bun:*`) only in `writer/runtime/` and `tests/_support/`; everything else uses `node:` modules and web standards
- Set `timeout: false` on a `fetch` that may wait longer than six minutes for data, and pass an abort signal. Bun ends such a request by default
- Shared types in `writer/types.ts`; use `unknown` with type narrowing instead of `any`
- JSDoc comments on functions
- Error responses follow RFC 9457 Problem Details format (`type`, `title`, `status`, `detail`)
- AGPL-3.0-or-later license header at the top of every source file

### TypeScript/Vue — Frontend (`reader-src/`)

- Vue 3 Single-File Components (`.vue`) with `<script setup lang="ts">`
- TypeScript strict mode; shared types in `reader-src/src/types/index.ts`
- **Double quotes** for strings (same as backend)
- Semicolons always used
- Composition API with composables (`use*.ts`) for state and logic
- Silent error handling — graceful degradation, no `console.error`
- Styles in component `<style scoped>` blocks and shared CSS files (`styles/base.css`, `styles/theme.css`)
- UI text in Traditional Chinese (zh-TW); comments and code in English
- Type-check and build with Vite: `bun run build:reader`
- Test with Vitest: `bun run test:frontend`
- Mock every request in a frontend test. `reader-src/src/__tests__/no-network.ts` fails a test file that sends one

### Frontend Technology Stack

- **Vue 3** — Composition API, `<script setup>` SFCs
- **Vue Router** — HTML5 history mode routing
- **Vite** — Build tool and dev server
- **Tailwind CSS** — Build-time via PostCSS (not CDN)
- **marked.js** — Markdown parser
- **DOMPurify** — HTML sanitization
- **Vitest** — Frontend unit testing
- **Google Fonts** — Iansui, Noto Sans TC/JP/SC, Noto Color Emoji

### Git Commits

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add new feature
fix: correct a bug
refactor: restructure without behavior change
docs: documentation only
style: formatting, no logic change
chore: maintenance tasks
```

Scoped variants are used when appropriate: `feat(plugins):`, `fix(reader):`.

Commit messages are written in English. Commit with `git commit -s`, which adds the `Signed-off-by` line. Do **not** add `Co-authored-by` trailers — attribute the work in the message body if it matters.

### Before finalizing a change

Both human and AI contributors MUST run the following two commands before declaring an implementation complete:

```
bun run fmt
bun run lint
```

Both scripts run Biome, which `bun install` installs at the pinned version. A lint error fails the command; a warning does not. CI runs `bun run fmt:check` and `bun run lint` in the `fmt-lint` job (`.github/workflows/ci.yaml`) on every push to `master`, every pull request targeting `master`, and `workflow_dispatch`; either command exiting non-zero marks the build red on the PR's checks list.

> **Note.** Branch-protection rulesets that would actually *block* merge on a red `fmt-lint` build are **recommended** but are **not** enabled on this repository today, and enabling them requires repo-admin action. They are deliberately out of scope for this change — the `fmt-lint` job ensures failures are *visible*, not that they are *unmergeable*.

The `test` and `coverage` jobs in CI run on Bun 1.4.4. Run the same commands locally:

```
bun install --frozen-lockfile
bun run typecheck
bun run check:vento-helpers
bun run build:reader
bun run test
bun run test:coverage
```

Dependency versions live in `package.json` with exact numbers. After changing one, run `bun install` and commit the updated `bun.lock`. Packages that the server needs at run time belong in `dependencies`; the container image installs only those.

**Suppression hygiene.** Suppress a lint finding only where it occurs, with `// biome-ignore lint/<group>/<rule>: <reason>`, for example `// biome-ignore lint/suspicious/noControlCharactersInRegex: rejects NUL bytes in path segments`. The reason explains why the rule does not apply at that site; Biome reports a suppression without one. The control-character patterns in path checks are deliberate: suppress the finding, never rewrite the pattern.

**Formatting commits.** A commit that contains nothing but the output of `bun run fmt` goes into `.git-blame-ignore-revs` with its full hash. `git config blame.ignoreRevsFile .git-blame-ignore-revs` makes the local `git blame` skip these commits.

**Scope.** `biome.json` covers source files only: `**/*.{ts,tsx,js,jsx,json,jsonc,yaml,yml,css}` for the formatter, and `**/*.{ts,tsx,js,jsx}` for the linter. Its exclusions keep files that Git ignores, hidden paths other than `.github/`, user story data in `playground/`, prompt content under `themes/`, generated output (`reader-dist/`, `coverage/`), vendored code (`**/vendor/`), `**/node_modules/`, Helm chart templates (`helm/heart-reverie/templates/`, which contain Go template syntax that is not parseable as YAML), and archived OpenSpec changes (`openspec/changes/archive/`) out of both. Style options and rules match the sibling `HeartReverie_Plugins/` repo, so change them in both. **Markdown is intentionally never reformatted** — prose discipline is the author's responsibility.

**Vue gap.** `.vue` Single-File Components are outside the scope, so they are neither formatted nor linted. Style inside `<script setup>` blocks relies on review. `.vue` type/behaviour coverage is provided by `vue-tsc` (run through `scripts/vue-tsc.ts` by `bun run build:reader`) and Vitest (`bun run test:frontend`). Do not run `vue-tsc` directly with Bun: it checks no `.vue` file and reports success.

## Architecture

### Plugin System

The plugin system uses manifest-driven discovery. Each plugin has a `plugin.json` declaring its capabilities. There are 8 built-in plugins (`context-compaction`, `dialogue-colorize`, `polish`, `reading-progress`, `response-notify`, `start-hints`, `thinking`, `user-message`) plus a `_shared/utils.js` module providing common frontend utilities (e.g., `escapeHtml`). See `docs/plugin-dev/` for additional documentation (note: those files may lag behind recent refactors).

Key classes:
- `PluginManager` (`writer/lib/plugin-manager.ts`) — scans `plugins/` and optional `PLUGIN_DIR`, validates manifests, loads modules
- `HookDispatcher` (`writer/lib/hooks.ts`) — registers and dispatches async lifecycle hooks with priority ordering
- `PluginRegisterContext` (`writer/types.ts`) — context object passed to plugin `register()`: `{ hooks: PluginHooks, logger: Logger }`; the `hooks` wrapper auto-binds the plugin name, and `context.logger` is always injected during hook dispatch

Plugin interaction layers:
1. **Prompt injection** — `promptFragments` field maps Markdown files to Vento template variables. Named-variable fragments containing `{{` are Vento-rendered with a limited context: `chapter_number`, `series_name`, `story_name`, and lore variables. Plugin-provided dynamic variables (e.g. `status_data`) are **not** available in fragment rendering.
2. **Prompt tag stripping** — `promptStripTags` field declares plain tag names or regex patterns to remove from previousContext when building prompts
3. **Display tag stripping** — `displayStripTags` field declares plain tag names or regex patterns to remove from frontend display during browser rendering
4. **CSS injection** — `frontendStyles` field declares CSS files to inject as `<link>` elements into the frontend `<head>` before JS modules load
5. **Backend hooks** — `backendModule` registers handlers for 5 lifecycle stages: `prompt-assembly`, `response-stream`, `pre-write`, `post-response`, `strip-tags`
6. **Frontend modules** — `frontendModule` provides browser-side rendering via `frontend-render` hook and notification handling via `notification` hook. Additional frontend hook stages are available for lifecycle integration:
   - `chat:send:before` — pipeline hook: handlers may transform the outgoing user message by returning a `string`; context is `{ message, mode: "send" | "resend" }`.
   - `chapter:render:after` — post-processing hook: handlers may mutate `tokens` after Markdown + initial DOMPurify pass; the dispatcher re-sanitizes any newly added or `.content`-mutated `html` tokens, so plugins never need to sanitize HTML themselves.
   - `chapter:dom:ready` — DOM-commit hook: fired by `ChapterContent.vue` via a `flush: "post"` watcher after Vue applies v-html to the live DOM; context carries `{ container, tokens, rawMarkdown, chapterIndex }`. Used by plugins (e.g. `dialogue-colorize`) that need to operate on the rendered DOM (text nodes, ranges) rather than the token array. Skipped while the chapter editor textarea is shown.
   - `action-button:click` — async dispatch hook fired when the user clicks a plugin-contributed button in `PluginActionBar`. Context exposes `{ buttonId, pluginName, series, name, storyDir, lastChapterIndex }` plus curried helpers `runPluginPrompt(promptFile, opts?)`, `notify(input)`, and `reload()`. The dispatcher only runs handlers whose owning plugin matches `context.pluginName` (origin-filtered) and awaits each handler's promise in priority order; unhandled rejections surface a default error toast.
   - `story:switch` / `chapter:change` — informational hooks fired on real navigation state changes (no veto). Contexts carry `previousSeries`/`previousStory` and `previousIndex` respectively.
7. **Action buttons** — `actionButtons` manifest field declares `ActionButtonDescriptor` entries (`id`, `label`, `icon?`, `tooltip?`, `priority?`, `visibleWhen?` with two-value enum `"last-chapter-backend" | "backend-only"`). Descriptors render in `PluginActionBar` (mounted between `UsagePanel` and `ChatInput`) and dispatch the `action-button:click` frontend hook. Click handlers typically call the curried `runPluginPrompt(promptFile, opts?)` helper, which drives `POST /api/plugins/:pluginName/run-prompt` (path-traversal-safe via `fs.realpath`, `.md`-only, route-rate-limited to 30/min). When called with `{ append: true, appendTag }`, the backend strips at most one outer `<{appendTag}>` wrapper from the response, atomically appends `\n<{appendTag}>\n…\n</{appendTag}>\n` to the highest-numbered chapter file, re-reads the chapter, and dispatches `post-response` with `source: "plugin-action"`, `appendedTag` set to the tag, and `content` set to the full chapter contents after the append. `appendTag` is OPTIONAL: calling with `{ append: true }` and **omitting** `appendTag` selects a tagless append — the backend `trim()`s the response and appends `\n{trimmed}\n` **verbatim with no wrapper element** (no wrapper-stripping pass), so any tags the model emitted (e.g. multiple `<image>` blocks) survive exactly, and `post-response.appendedTag` is `null` for that run (a string for tagged append, `null` for tagless append, omitted for chat/replace/discard). An explicit `appendTag: null`, an empty string, or a malformed tag is still rejected with HTTP 400 `plugin-action:invalid-append-tag`. The dispatcher filters `action-button:click` handlers by `originPluginName` so plugins only see clicks on their own buttons.
8. **Plugin logger** — each plugin receives a scoped logger via `PluginRegisterContext`; `HookDispatcher` injects `context.logger` during dispatch
9. **Parallel dispatch** — 並行分派受 `PARALLEL_ALLOWED` allowlist（`prompt-assembly`/`post-response`/`response-stream`）+ `readOnly:true` 契約限制；`response-stream` 須伴 `readOnly` 否則 reject；未宣告 `hooks[]` 完全不受影響。

### Lore Codex

File-based world-building knowledge system with scoped passages (典籍). Replaces the old `scenario.md` approach. See `docs/author/lore-codex.md` for full user-facing documentation.

- **Three scopes**: global (`_lore/`), series (`<series>/_lore/`), story (`<series>/<story>/_lore/`) — co-located with story data
- **Passage format**: `.md` files with YAML frontmatter (`tags`, `priority`, `enabled`)
- **Tag system**: frontmatter tags + directory-as-tag + filename-as-tag, normalized for template variable names (lowercase, hyphens/spaces → underscores)
- **Template variable injection**: `lore_all` (all enabled passages), `lore_<tag>` (per-tag), `lore_tags` (tag name array)
- **API**: CRUD routes under `/api/lore/` for managing passages
- **Underscore convention**: directories starting with `_` are system-reserved (e.g., `_lore/`) and excluded from series/story listings

Key files:
- `writer/lib/lore.ts` — Core library: frontmatter parsing, tag normalization, scope collection, template variable generation
- `writer/routes/lore.ts` — REST API routes for passage CRUD

### Per-Story LLM Settings

Each story may carry a `_config.json` file beside its chapter files to override the server's default LLM sampling parameters for that story only. The file is a JSON object containing any subset of: `model`, `temperature`, `frequencyPenalty`, `presencePenalty`, `topK`, `topP`, `repetitionPenalty`, `minP`, `topA`, `reasoningEnabled`, `reasoningEffort`, `maxCompletionTokens`. The exhaustive whitelist is exported as `STORY_LLM_CONFIG_KEYS` from `writer/lib/story-config.ts` and is the single source of truth for the validator, the `GET /api/llm-defaults` route payload, and the frontend settings form. Missing fields fall back to the corresponding `LLM_*` environment variable. `reasoningEnabled` defaults to `true` and `reasoningEffort` defaults to `"medium"`; `reasoningEffort` must be one of the 7-value enum: `"none"`, `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, `"max"`. `maxCompletionTokens` is `number | null`: a positive safe integer caps tokens, an explicit `null` carries the meaning "no application-level limit" and causes the engine to omit `max_completion_tokens` from the upstream request body. `maxCompletionTokens` is the ONLY field where `null` is meaningful — for every other field, `null` and missing both mean "fall through to env defaults". The `LLM_API_BASE_URL`, `LLM_API_MODE`, and `LLM_API_KEY` are **not** per-story configurable. `LLM_REASONING_OMIT` is a deployment-level escape hatch (for strict OpenAI-compatible providers that reject unknown fields) and is **not** exposed in `_config.json`.

- **Location**: `playground/<series>/<story>/_config.json` (underscore prefix keeps it out of chapter listings)
- **API**: `GET /api/:series/:name/config` returns overrides (`{}` when absent); `PUT /api/:series/:name/config` validates and atomically persists them. PUT returns 404 when the story directory does not exist — it never implicitly creates a story. `GET /api/llm-defaults` (auth-required, `Cache-Control: no-store`) returns the resolved server-side defaults for every whitelisted key — used by the frontend settings page to display the value that will apply when an override is unset.
- **Validation**: whitelist-only parsing strips unknown keys; for every field except `maxCompletionTokens`, `null`/`undefined` are silently dropped; `model` must be a non-empty string, numeric fields must be finite numbers; `maxCompletionTokens` is tri-state (`undefined` is dropped; `null` is preserved as "no application-level limit"; otherwise must be a positive safe integer); violations return 400 Problem Details.
- **Merge semantics**: `Object.assign({}, llmDefaults, overrides)` in `resolveStoryLlmConfig()` — applied once per chat request just after `storyDir` validation, before the upstream LLM fetch body is built.
- **Frontend**: `/settings/llm` page with story picker + per-field override toggles (`useStoryLlmConfig` composable). When an override is disabled, the field shows the resolved default (read-only) loaded from `GET /api/llm-defaults`; toggling override-on seeds the input from that default value.

Key files:
- `writer/lib/story-config.ts` — validate/read/write/resolve helpers plus `STORY_LLM_CONFIG_KEYS` whitelist constant and typed error classes
- `writer/routes/story-config.ts` — GET/PUT route handlers
- `writer/routes/llm-defaults.ts` — `GET /api/llm-defaults` route

### OpenRouter App Attribution

Every upstream chat request carries three hard-coded OpenRouter [app-attribution headers](https://openrouter.ai/docs/app-attribution) so HeartReverie appears on OpenRouter's public rankings and per-model "Apps" tabs:

- `HTTP-Referer: https://github.com/jim60105/HeartReverie`
- `X-OpenRouter-Title: HeartReverie` (plain ASCII; OpenRouter's rankings UI does not render non-Latin-1 / percent-encoded titles legibly, so the project name's CJK suffix is intentionally omitted from the wire value)
- `X-OpenRouter-Categories: roleplay,creative-writing`

The values live in a single frozen module-level constant `LLM_APP_ATTRIBUTION_HEADERS` near the top of `writer/lib/chat-llm-fetch.ts`. They are intentionally **not** configurable — no env vars, no `_config.json` keys, no API surface. The headers are sent on every upstream request (both transports) regardless of the configured `LLM_API_BASE_URL`; most non-OpenRouter providers ignore unknown headers, but strict or privacy-sensitive providers may log or reject them — those operators should fork and clear the constant.

**Forks**: if you fork HeartReverie and want to attribute your usage separately, edit `LLM_APP_ATTRIBUTION_HEADERS` in `writer/lib/chat-llm-fetch.ts` (set `HTTP-Referer` to your project URL, update or clear the title and categories). Forks may also replace the constant with `{}` if they intentionally want no attribution.

### Prompt Rendering Pipeline

1. `buildPromptFromStory()` reads chapters, strips tags, loads status YAML, detects first-round, returns `{ messages: ChatMessage[], ... }`
2. `renderSystemPrompt()` resolves lore variables via `resolveLoreVariables()`, collects plugin variables via `getPromptVariables()`, generates a per-render `__messageState = { nonce: crypto.randomUUID(), messages: [] }`, then renders `system.md` through the Vento engine (with the `messageTagPlugin` from `writer/lib/vento-message-tag.ts` installed)
3. After Vento returns, `splitRenderedMessages()` walks the rendered string, replaces per-render sentinels with their captured `{role, content}` entries from `__messageState.messages`, treats non-whitespace top-level text segments as `system` messages, and coalesces adjacent `system` runs
4. `assertHasUserMessage()` rejects the render with a `multi-message:no-user-message` error (surfaced as a 422 RFC 9457 Problem Details) if no `user`-role message was emitted — **the template is the authoritative source of the upstream `messages` array; the chat layer no longer auto-appends a trailing user turn**
5. The assembled `ChatMessage[]` is sent verbatim as the upstream LLM request body's `messages`; the LLM response is streamed back, written incrementally to the chapter file, tags stripped, post-response hooks dispatched

Error tags surfaced through `buildVentoError()` for the message-tag pipeline (grep for these to find handling sites): `multi-message:invalid-role`, `multi-message:nested`, `multi-message:no-user-message`, `multi-message:assembly-corrupt`.

See `docs/author/prompt-template.md` for the `{{ message }}` tag syntax, role validation, ordering / coalescing semantics, worked multi-turn examples, and the Prompt Editor cards-mode UI (per-message cards, raw-text fallback toggle, lossy-strip warning, pre-save validity guard).

### Frontend Rendering Pipeline

Custom XML blocks from LLM output are processed using the **Extract → Placeholder → Reinsert** pattern (implemented in `reader-src/src/lib/markdown-pipeline.ts` and the `useMarkdownRenderer` composable):
1. Extract XML blocks (e.g., `<thinking>`, `<user_message>`) before markdown parsing — extraction is delegated to individual plugin frontend modules via the `frontend-render` hook
2. Replace with HTML comment placeholders
3. Run `marked.parse()` + DOMPurify sanitization
4. Reinsert extracted blocks as rendered HTML components

This prevents markdown from mangling component HTML inside custom XML blocks.

`<ChapterContent>` is gated on `pluginsSettled` (true after `usePlugins().initPlugins()` runs to completion, success or failure) so first render always sees a populated plugin hook registry; failures surface as a toast rather than a silently empty render. `currentContent` lives in `useChapterNav` as a `shallowRef<string>` and is written exclusively through the private `commitContent(next)` helper, which calls `triggerRef(currentContent)` even on byte-identical writes and bumps a sibling `renderEpoch: Ref<number>` so non-`shallowRef`-aware effects (the sidebar relocation watch in `ContentArea.vue`) also re-run. After a chapter edit, `ChapterContent.vue` calls `useChapterNav().refreshAfterEdit(targetChapter)` to reload the chapter list and stay on the edited chapter, instead of jumping to the last chapter.

### WebSocket Streaming

The server exposes a WebSocket endpoint at `GET /api/ws` for real-time streaming:

- **Single connection** — one WebSocket per client, registered before body-limit and auth middleware in `writer/app.ts`
- **First-message auth** — client sends `{ type: "auth", passphrase }` as the first message; server validates with timing-safe comparison, responds `auth:ok` or `auth:error` (close code 4001)
- **JSON protocol** — all messages are `{ type: "...", ... }` discriminated unions defined in `writer/types.ts` (`WsClientMessage` / `WsServerMessage`)
- **Chat streaming**: `chat:send` and `chat:resend` use `executeChat()` in `writer/lib/chat-shared.ts`. Each SSE chunk goes to the chapter file and `chat:delta`. The request ends with `chat:done` (optional `usage: TokenUsageRecord | null` and `incompleteReason`), `chat:aborted` or `chat:error`. Under the generation lock, `chapter-set-aside.ts` journals the original chapter and companions in the private data-root directory `.hr-resend-v1/`. Successful sync and close precede commit. Usage append and `post-response` follow commit once. Before listening, a writable server restores pending originals and finishes committed cleanup without replaying hooks. Chat and continue retry under lock. Legacy `_resend` and `_resend.discard` entries require manual recovery.
- **Stop generation**: `chat:abort` closes the upstream connection via `AbortSignal`. A replacement restores the original on cancellation or disconnect before a provider terminal event. A later stop leaves the terminal outcome intact. Ordinary sends retain partial text.
- **Plugin action streaming** — `plugin-action:run` / `plugin-action:abort` client envelopes drive the `POST /api/plugins/:pluginName/run-prompt` route over WebSocket; the server emits `plugin-action:delta` (per-chunk progress), `plugin-action:done` (final `{ content, usage, chapterUpdated, appendedTag }` payload), `plugin-action:error` (RFC 9457 Problem Details), or `plugin-action:aborted` (skips the chapter append and the `post-response` dispatch). The HTTP fallback returns the final JSON only with no streaming progress.
- **Story subscription**: `subscribe` starts one-second polling of the story directory. The server pushes `chapters:updated` on count change and `chapters:content` when the last chapter, its content, state diff or incomplete reason changes
- **Frontend composable** — `useWebSocket.ts` singleton manages connection, auth handshake, and exponential backoff reconnection (1s → 30s cap)
- **Graceful degradation** — `useChatApi.ts` uses WebSocket when connected, falls back to HTTP POST; `useChapterNav.ts` disables polling when WebSocket is active, resumes on disconnect
- **Idle timeout** — an authenticated connection that sends nothing for 60 seconds is closed with code 4002; the timer does not run while a generation or a story subscription is active

Key files:
- `writer/routes/ws.ts` — WebSocket upgrade handler and message dispatching
- `writer/lib/chat-shared.ts` — Shared chat logic (extracted from HTTP handler, reused by WebSocket)
- `reader-src/src/composables/useWebSocket.ts` — Frontend WebSocket connection management

### Replacement outcomes

These rules apply when a resend replaces an existing chapter. A resend without chapters uses ordinary send semantics. Require nonblank model content and story text after stream hooks, excluding reasoning and user envelopes.

| Provider evidence | Result with body text |
|---|---|
| Stop, completion, `[DONE]` or token limit | Commit normally. |
| Content filter | Commit with `content_filter`. |
| EOF or read failure before a terminal event | Commit with `interrupted` unless cancelled. |
| Unknown finish or missing/other incomplete reason | Commit with `provider_incomplete`. |
| Explicit error or precommit failure | Restore the original or block writes pending recovery. |

No usable body also restores the original. `NNN-incomplete.json` binds the reason to the chapter revision outside Markdown and usage. HTTP results, `chat:done`, chapter reads and `chapters:content` expose `incompleteReason` for partial answers. Atomic append and insertion stage a `.next` binding across the rename. Continue appends in place. A full rewrite clears status.

### Security Patterns

- **Authentication**: Passphrase via `X-Passphrase` header (HTTP) or first-message auth (WebSocket), timing-safe comparison (`timingSafeEqual` from `node:crypto`). Below `/api/`, only `GET /api/themes`, `GET /api/themes/:id` and the WebSocket endpoint answer without the header; a public route is registered before the check in `writer/app.ts`
- **Rate limiting**: Global 300 req/min, auth 30 req/min, chat 30 req/min, preview-prompt 60 req/min (WebSocket bypasses rate limiting)
- **Path traversal prevention**: `isValidParam()`, `safePath()`, `isPathContained()`, `isValidPluginName()` — all enforce directory boundaries
- **SSTI prevention**: `validateTemplate()` whitelist-only parser for user-submitted Vento templates — blocks function calls, property access, `process.env`, every pipe filter that is not in `TEMPLATE_FILTERS` (`writer/lib/vento-helpers.ts`), and every name that cannot be a template variable (reserved words, globals, `Object.prototype`, `it`, `echo`)
- **Frontend security**: DOMPurify on all rendered HTML, CSP via `<meta>` tag with SRI hashes
- **HTTP hardening**: Hono secureHeaders middleware

## OpenSpec Workflow

The project uses a spec-driven development workflow managed by OpenSpec skills in `.github/skills/`. Specifications live in `openspec/specs/`, changes are proposed/implemented/archived through `openspec/changes/`. Do not modify files under `openspec/` without following the OpenSpec workflow.

## Important Constraints

- Do **NOT** read or modify files under `playground/` — they contain user story data
- A backend test must not touch `playground/` either. `tests/_support/playground-guard.ts`, which `bunfig.toml` loads before every test file, moves `PLAYGROUND_DIR` to a temporary directory and fails a test file that uses the story data through the default import of `node:fs/promises`. Bun reads `bunfig.toml` only from the working directory, so start the backend tests from the repository root. The guard does not see `node:fs`, named imports, `Bun.write()`, child processes, or calls that reach `playground/` from a directory above it or through a link. In test files, use the default import of `node:fs/promises` for files. A child process has to inherit `process.env` or set `PLAYGROUND_DIR` itself, because the default is `playground/` of the checkout in every working directory. If it loads `.env` or writes to relative paths, give it a temporary directory as its working directory, too
- Do **NOT** commit `.env` or `.certs/` — they are gitignored
- Run tests: `bun run test` (backend + frontend), `bun run test:backend`, `bun run test:frontend`; plugin tests separately: `bun test --no-env-file --isolate ./tests/plugins`
- The frontend **has a build step**: `bun run build:reader` — edit sources in `reader-src/`, built output goes to `reader-dist/`
- `system.md` is a Vento template — treat it as code, not documentation
- `system.md` uses `{{ lore_scenario }}` (from lore codex) instead of the old `{{ scenario }}` core variable
- Plugin `name` in `plugin.json` must match its directory name exactly
