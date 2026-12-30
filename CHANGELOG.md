# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.2] - 2026-12-31

### Fixed

- Resending the last chapter works again when a plugin updates `current-status.yaml` while the prompt is prepared, as the `state` plugin does. Before, the resend failed and the story then refused every message and edit with `Story recovery required`, even after a restart.
- A resend that fails or is cancelled in this situation restores the previous chapter and status.
- Stories blocked by this problem recover after the upgrade, when the server starts or at the next write. You do not need to move or delete any files. Servers in reader-only mode do not run this recovery.

## [1.0.1] - 2026-12-30

### Removed

- The reader header no longer shows the line about write access and the active prompt. This includes its notices about reader-only mode, an unreadable or blank prompt file and a prompt path replaced by the container helper. To check these after deployment, call `GET /api/prompt-status`. Reader-only mode still blocks writes.

### Fixed

- Number fields beside sliders in plugin settings keep what you type. Entering `960` no longer turns the first `9` into the minimum of `64`. A number outside the allowed range stays in the field with an error message, and saving is disabled until you correct it. The slider keeps its limits.
- In plugin settings, the button that fetches options no longer touches the field beside it.

## [1.0.0] - 2026-12-30

### Added

- The reader shows which prompt is active after sign-in and warns when the container helper replaced a host path. The prompt editor previews unsaved edits with the current chat input. It suggests corrections for likely variable typos without blocking generation.
- Use `POST /api/stories/:series/:name/chat/resend` with the same request body as chat to replace the last chapter. The prompt omits that chapter but keeps its original number, even when chapter numbers have gaps. With no chapters, resend works like a new send.
- Plugin settings accept custom entries in open multi-select fields even when suggestions are offline. Automatic lookups require both the saved and current settings to enable the plugin. A manual refresh can fetch suggestions for one field without saving.

### Changed

- **Breaking upgrade:** HeartReverie now requires Bun 1.4.4 or later instead of Deno. Upgrade the core and plugin images together. Stories need no conversion. For a local installation, run `bun install`, then `bun run build:reader` and `bun run start`. Run development scripts from a checkout.
- **Backend plugins:** Replace uses of the Deno global with Node.js APIs and install plugin dependencies with `bun install` in the plugin directory or its parent. The server no longer downloads packages or maps bare imports. For `jsr:` and `npm:` imports, the installed version takes precedence over the requested version. Routes now receive only `remoteAddr.hostname` for the peer in `c.env`. For services that can stay silent for six minutes, set `timeout: false` on Bun fetch requests and supply an abort signal with a suitable deadline.
- **Check local configuration.** Set `PASSPHRASE` for API access. In the server's working-directory `.env`, replace variable references such as `$VAR` with their full values. Dollar signs now stay literal. Double quotes still interpret `\n` but preserve `\t`, `\r` and the backslash in `\"`. Backticks act as quotes and multiline values retain boundary line breaks. Helm and orchestrator variables are unaffected.
- **Reader-only mode now blocks writes on the server.** Remove `HEARTREVERIE_READER_ONLY=1` to resume writing or syncing reading progress. Reading and exporting still work, as do prompt previews and template checks. The server refuses generation and plugin actions over HTTP and WebSocket.
- **Check custom prompts before upgrading.** A missing `PROMPT_FILE` selects the bundled prompt. A blank or unreadable file blocks preview and generation. The container helper replaces absolute host paths for prompts, themes and logs with container defaults and reports the change. Recreate the container after changing the prompt path.
- **Template restrictions apply to saved prompts and plugin fragments.** After `|>` use only `empty`, `escape`, `unescape`, `trim`, `trimStart`, `trimEnd`, `toUpperCase` or `toLowerCase`. Rename variables and loop names that collide with reserved names such as `process`, `constructor`, `it` or `echo`. Write comments as `{{# note #}}` and whitespace trimming as `{{- user_input }}`. The editor reports prohibited tags before other errors. A rejected lore passage renders as plain text and cannot be saved until corrected. An invalid fragment prevents the plugin from loading, and an invalid action prompt fails when invoked.
- **API clients:** In `POST /api/stories/:series/:name/preview-prompt` responses, read `misspelledVariables` instead of `errors`. The placeholder `variables.scenario` is gone.
- **Resending can replace a chapter with partial text.** When usable prose survives filtering or an interrupted provider stream, the reader marks the replacement incomplete. HTTP and WebSocket clients receive `incompleteReason` (`content_filter`, `interrupted` or `provider_incomplete`). Reaching the token limit counts as complete. Cancelling before the provider finishes, receiving no usable prose or encountering an explicit error restores the original chapter and state. Ordinary sends and continuations still keep partial text.
- **Resend recovery requires a stable server UID** and a local filesystem with hard links. Keep the private `.hr-resend-v1/` directory on the same filesystem as the stories. Stop the server before backing up the data root, including this directory. Finish recovery and cleanup before moving data or downgrading. A writable restart recovers verified resends. If legacy `_resend` or `_resend.discard` directories block a story, back up and compare the files before moving those directories outside the story. Preserve disputed recovery records for manual review.
- **Check plugin manifests.** Module paths must be strings. Use arrays of objects for `promptFragments` and `parameters`, with string parameter names and string fragment paths and variables. The startup log identifies rejected fields.
- **Review `promptStripTags` and `displayStripTags`.** Patterns now honor their own `i`, `m` and `s` flags in prompts, the reader and exports. Add `i` for case-insensitive matching. Plain tag names still ignore case. Replace numbered backreferences with named ones. Invalid patterns and repeated or unsupported flags produce warnings without disabling other rules.
- Custom themes can no longer override `font-monospace` or the background, border and text colors for warning, info and error messages in the settings and template editors.

### Fixed

- Chat and the prompt editor now explain failed requests and identify rejected tags with file and line details when available. Late responses and failed saves no longer discard edits. The template editor avoids false warnings for comments, guarded variables and unused lore tags.
- Switching stories keeps settings and tools open. Switching plugins no longer mixes their settings. List edits take effect on save, unavailable choices remain visible, and actions that request fresh options now reload them without dropping edits.
- A broken plugin no longer prevents startup. If an external replacement fails, the built-in plugin keeps its own settings rules.
- Branching and generation no longer overlap on the same story. Edits and continuations reuse existing chapter filenames instead of creating duplicates. The server refuses unsafe linked targets for chapter and lore writes.
- Saving writable prompts and lore owned by another user no longer empties the file when permissions cannot be changed. Directory paths return 404 on read or deletion and 409 on save. Prompt filenames containing a backslash now work.
- Active stories, generations and plugin actions keep WebSocket connections open past the 60-second idle limit. Cancelling a reused request ID stops all matching generations.
- `scripts/serve.sh` works from any checkout and respects shell overrides. `scripts/podman-build-run.sh` uses the container's port and data directories even when the host sets different values in `.env`.

### Security

- **Plugin frontends no longer receive saved secrets.** Top-level `writeOnly` values appear as `null` in `GET /api/plugins` and frontend settings. Use saved credentials in the backend. Authenticated option requests reject redirects and other origins.
- **Unreadable plugin settings are protected from overwrite.** The plugin uses defaults and the settings API returns 409. Use the settings page or `POST /api/plugins/:name/settings/set-aside` to retain the damaged file as `config.json.bak-<time>` and start again.
- If an external replacement fails or the server cannot inspect `PLUGIN_DIR`, affected built-in plugins ignore shared settings except explicit disablement. Saving or setting aside the file returns 409. Back up `config.json`, fix the plugin or its absolute directory path and permissions, then restart.
- Under `/api/themes`, only GET requests for the theme list and individual themes remain public. Send `X-Passphrase` for other requests.
- Unauthenticated clients can no longer exhaust WebSocket slots with plain HTTP requests. The server limits incoming messages and unread outgoing data to 1 MiB each. Long templates with unclosed tags no longer stall other requests.

## [0.14.0] - 2026-11-29

### Changed

- **New built-in sampling defaults.** Installations that rely on the engine defaults instead of setting their own values will see different prose: temperature is now `0.7`, frequency penalty `0`, presence penalty `1.5`, top-k `20`, top-p `0.8`, repetition penalty `1`, and reasoning effort `medium` (previously `0.1`, `0.13`, `0.52`, `10`, `0`, `1.2`, and `xhigh`). No action is required to keep the new behaviour; to retain the old feel, set the corresponding `LLM_*` environment variables (or per-story `_config.json` overrides) explicitly.
- **Pre-built external-plugin image now ships with every core release.** `quay.io/<owner>/heartreverie_plugins:latest` is built and published in the same release run as the core `latest` image and is based on that exact core build, so a plugin image always matches the engine it was built against. The previous cross-repository dispatch to the separate plugins project has been retired; nothing needs to change in your deployment unless you consume that image, in which case it now updates together with the core image.

### Fixed

- **A timed-out generation no longer blocks your next request.** When a chat message or plugin run went past the browser's request timeout, the page stopped waiting but the server kept generating the orphaned request, so an immediate retry was rejected with a `409` "concurrent generation" error until the old run finished. A timeout now cancels the server-side generation and waits for the story lock to be released before reporting the failure; a timed-out request is still reported as 請求逾時, never as a user-initiated stop.
- **Long generations get 15 minutes instead of 5 before timing out.** Long chapter writes and plugin rewrites that previously reached the client timeout mid-stream now run to completion.

## [0.13.0] - 2026-11-28

### Added

- **Upstream wire-protocol selector (`LLM_API_MODE`).** HeartReverie can now talk to providers over either the OpenAI Responses API or Chat Completions. `auto` (the default) tries Responses first and, when the provider answers 404, 405, or 501, retries the same generation over Chat Completions; the fallback is remembered per base URL and model until the process restarts. Set `responses` or `chat-completions` to pin a single protocol. Continuous writing (`continue-last-chapter`) always uses Chat Completions because it relies on the assistant prefill.
- **Accurate transport reporting for plugin authors.** The `pre-llm-fetch` hook payload now includes `transport` (the protocol attempted first) and exposes Responses payloads under `input` instead of `messages`; `post-response.endpoint` reports the endpoint that actually served the request, i.e. the Chat Completions URL after a fallback.

### Changed

- **BREAKING: `LLM_API_URL` is removed and replaced by `LLM_API_BASE_URL`.** The configured value is now the OpenAI-SDK-style API root (`https://openrouter.ai/api/v1`) and the engine appends `/responses` or `/chat/completions` itself. Setting the old variable to a non-empty value stops startup with an explicit error before the server listens. To upgrade, replace `LLM_API_URL=https://openrouter.ai/api/v1/chat/completions` with `LLM_API_BASE_URL=https://openrouter.ai/api/v1`; Helm users must rename the key from `env.LLM_API_URL` to `env.LLM_API_BASE_URL` (including in externally managed Secrets). Base URLs must be absolute `http(s)` values without a query string, fragment, or endpoint path.
- **Sampler coverage may require pinning.** If your provider depends on OpenRouter-only sampler knobs (`repetition_penalty`, `min_p`, `top_a`) or rejects Responses requests with 400/422 instead of 404/405/501, set `LLM_API_MODE=chat-completions` to skip the Responses attempt entirely.
- **Upstream billed cost only on Chat Completions.** Requests sent over the Responses API carry `store: false` and no `usage` opt-in, so the provider-reported cost in `/api/stories/:series/:name/usage` appears only for Chat Completions calls (or when a Responses terminal event supplies its own `usage.cost`).

### Fixed

- **Base URLs containing credentials are rejected at startup.** A value such as `https://user:pass@host/v1` would have been turned into an implicit Basic `Authorization` header by the HTTP client, bypassing the Bearer-only key contract; startup now fails with a credential-redacted message, and opaque or non-HTTP input is no longer echoed back.

## [0.12.1] - 2026-09-01

### Fixed

- **Backend test suite works on Deno 2.9.6+.** Deno 2.9.6 changed how arguments after `--` are parsed, making `deno eval -- <code>` silently stop executing the code; this broke the 20 subprocess-based config tests on CI. The tests now pass the code in the documented plain positional form and run green on Deno 2.9.0 through 2.9.6 and later.
- **Reading-progress test time bomb removed.** The scroll-restore test fixtures hard-coded a `lastReadAt` timestamp older than the plugin's 90-day retention window, so the frontend suite failed deterministically in every run after 2026-08-20. Fixtures now generate a fresh timestamp at run time; plugin behaviour is unchanged.

## [0.12.0] - 2026-08-23

### Added

- **`max` reasoning effort level**: A new `"max"` tier is now accepted everywhere reasoning effort is configured (`LLM_REASONING_EFFORT` env var, per-story `_config.json`, and the `/settings/llm` frontend select), enabling the highest provider reasoning budget (e.g. `o3`-class extended-thinking modes) alongside the existing `none`/`minimal`/`low`/`medium`/`high`/`xhigh` values.
- **Optional `LLM_API_KEY`**: `LLM_API_KEY` is no longer required — keyless local/private providers (Ollama, vLLM, LM Studio) now work without a key. The upstream `Authorization: Bearer <key>` header is only attached when a key is configured (the literal `Bearer undefined` header is gone), and the chat/continue flows proceed with a debug-level note instead of a fatal missing-key error.

### Changed

- **Playground gitignore consolidation**: The entire `playground/` directory is now ignored from the root `.gitignore`, and the redundant `playground/.gitignore` file was removed.

### Security

- **Lore SSTI hardening**: The `validateTemplate()` whitelist is now enforced on the lore write path (`PUT /api/lore/...`), returning HTTP 422 listing the offending expressions instead of writing unsafe passage bodies to disk; every lore passage body containing `{{` is revalidated at render time, and failing bodies are used raw (never executed) with a warning log.
- **WebSocket pre-auth DoS hardening**: Non-string (binary) pre-auth frames are rejected outright (close 1003) before size measurement; a pre-auth payload byte cap is enforced before `JSON.parse` (close 1009); the socket is closed (4001) after a non-auth first message; an auth-deadline timer (close 4002) was added, and a global concurrent-connection cap (close 1013) with two-state per-connection accounting prevents count leaks or double-release.

## [0.11.0] - 2026-06-29

### Added

- **Paragraph-anchored insert mode for action buttons**: Plugin action buttons can now use `insert: true` in `runPluginPrompt` to splice LLM-generated content between specific paragraphs instead of appending or replacing. The model receives a `numbered_paragraphs` Vento variable and returns a JSON insertion envelope; the backend applies edits atomically under the per-story generation lock and surfaces `chapterInserted`/`insertedCount` in the HTTP and WebSocket responses. A new `insert-transform` backend hook stage lets plugins transform the insertion envelope before it is applied.
- **Typed directive for the polish action button**: The ✨ 潤飾 button now reads the chat textarea at click time. A non-empty value steers the chapter rewrite as a one-off directive; an empty textarea preserves the original polish behavior. A new shared `useChatInput()` composable exposes the live (typed-but-unsent) chat-input text to other reader components, tracking the active story key and reseeding from sessionStorage on story switch to prevent cross-story leakage.
- **Playground sync script**: `scripts/sync-playground.sh` — a POSIX sh helper for syncing the local `playground/` directory with a HeartReverie pod's `/app/playground` PVC mount via `kubectl cp`. Supports push/pull directions, interactive mode, `--route` for scoped syncs, `--clean` for mirror semantics, `--dry-run`, and `--list` for a diff view. Auto-excludes underscore-prefixed system directories by default, auto-backs up before destructive cleans, and resolves the target pod via the Helm chart's label selector.

### Fixed

- **`<user_message>` block lost on replace-mode plugin runs**: Clicking the polish button (or any other replace-last-chapter plugin) silently discarded the user's own `<user_message>` block. Replace mode now captures the leading `<user_message>` envelope before stripping tags (so the LLM never sees it), and re-prepends it after the chapter is written — with a de-duplication guard that drops a model-emitted leading block first. This fix applies to every replace-mode plugin, not just polish.
- **SSTI whitelist incorrectly rejected trim-marked Vento templates**: The `validateTemplate` whitelist blocked leading/trailing whitespace-trim markers (`{{-` / `-}}`), causing every polish run with a typed directive to fail with HTTP 422. Single leading/trailing trim markers are now stripped from the tag body before whitelist evaluation; doubled markers and member access still fail.

## [0.10.0] - 2026-06-14

### Added

- **Tagless plugin-action append**: Plugins driving `runPluginPrompt({ append: true })` may now omit `appendTag` to append the model's trimmed output verbatim, with no wrapper element — so multi-block responses (e.g. several `<image>` blocks) survive exactly as emitted. An explicit `null`, empty string, or malformed tag is still rejected, keeping omission the single, symmetric opt-out for both append and replace modes.

### Changed

- **Unified frontend API errors**: All REST clients now raise a single structured `ApiError` (carrying status, type, title, and a detail-first message), replacing three separate hand-rolled error parsers across the template, chat, and plugin-action paths while preserving existing error messages and codes.
- **Consolidated chat error handling**: HTTP and WebSocket chat paths share one error-translation routine, and the frontend routes all WebSocket requests through a shared lifecycle wrapper for consistent behavior.
- **Internal refactors for maintainability**: Deduplicated the state-diff reader, chapter delete-last logic, and template-file reading into shared library helpers, and fixed several module-layering issues — no user-facing behavior change.
- **Backend error visibility**: Plugin-action and state-diff failures are now logged with context instead of being swallowed silently.

### Fixed

- **Edit/rewind/delete race during generation**: Concurrent chapter edits, rewinds, or deletions to a story that has an in-flight LLM generation are now serialized via an atomic generation lock, closing a time-of-check/time-of-use race; conflicting concurrent edits to the same story correctly return HTTP 409.

## [0.9.0] - 2026-06-03

### Added

- **Plugin display names**: Plugin manifests now carry a required `displayName`, and the reader surfaces the localized (zh-TW) name in the settings sidebar, plugin-settings heading, save-success toast, and template file-tree group headers. All eight built-in plugins ship localized labels (上下文壓縮, 對話著色, 文字潤飾, 閱讀進度, 回應通知, 開場提示, 思考鏈, 使用者訊息).
- **Documentation site**: A full Docsify-powered documentation site now lives under `docs/`, organized by reader persona (getting-started, self-host, author, plugin-dev, reference, contributing), with a cover page, quick-start tutorial, an embedded screenshot gallery (Reader, Writer, Tools, Template Editor, plugin settings, themes), and a screenshot-recipe authoring guide. It publishes automatically to GitHub Pages on every push to `master`.

### Changed

- **Localized plugin terminology**: Built-in plugin labels, descriptions, and settings copy were rewritten for consistent Traditional Chinese terminology across the UI.
- **Streamlined README**: The README was trimmed to a concise quickstart that links out to the new documentation site instead of duplicating the full environment-variable table, theme details, and plugin catalog inline.
- **Reading-area sidebar scrolling**: The desktop sidebar no longer imposes a viewport-height cap or its own scroll region; it scrolls naturally with the page, and plugin-owned panels manage their own scrolling.

### Fixed

- **Template Editor plugin fragments**: Plugin prompt fragments referenced with the documented `./snippet.md` convention are no longer rejected, so all plugin fragments are viewable in the Template Editor again. Path validation was also tightened so legitimate names like `foo..bar.md` are accepted while traversal attempts remain blocked.

### BREAKING CHANGES

- **`displayName` is now a required plugin manifest field**: Plugins whose `plugin.json` omits `displayName` (or provides a non-string / empty / whitespace-only value) will fail to load. **Migration**: add a `displayName` string to each plugin manifest; the slug (`name`) continues to drive routing, API URLs, and storage keys.

## [0.8.0] - 2026-05-24

### Added

- **Mobile drawer navigation**: Reader gains a slide-out drawer for series, stories, and chapters on small screens, with in-place story loading so switching stories no longer triggers a full reload.
- **Independent scrolling for settings and tools layouts**: The settings page and tools menu each keep their own scroll position, so navigating between long panels no longer resets the user's place.

### Changed

- **Reactive chat-input visibility across transitions**: Chat input visibility now reacts to series, story, and backend-mode state changes, fixing the input bar getting stuck visible or hidden after deeplinks, single-chapter selector picks, multi-chapter goToLast jumps, navigate-away events, and new-story flows.
- **Reading-area vertical spacing**: Chapter toolbar gains a 1rem top margin for breathing room and the sidebar no longer pins below the page header — it scrolls with the chapter column instead.
- **Reading-progress at-top behavior**: When the saved scroll position is essentially zero, restore now snaps the chapter to the top of the content area instead of pulling the toolbar behind the sticky header.
- **Cross-chapter resume prompt**: Only shown on the initial page load; it no longer interrupts subsequent in-session chapter navigation.
- **Chapter rendering during streaming**: The reader preserves the chapter's rendered DOM across stream updates, eliminating flicker and scroll drift while the LLM is writing.
- **Plugin settings copy**: Built-in plugin settings descriptions rewritten for end-user readability.
- **Documentation refresh**: Engine README, plugin-system / prompt-template / lore-codex docs, and every built-in plugin README audited for drift, polished for clarity, and aligned with the project's Traditional Chinese writing guideline.

### Fixed

- **Scroll drift during LLM streaming**: The reader no longer jumps mid-stream when content is appended to the active chapter.
- **Sibling `.js` modules**: Plugin frontend modules can again import sibling `.js` files that are listed in the manifest's asset allowlist.
- **Reading-progress local/file mode parity**: Local-storage mode now applies the same at-top snap rule as file mode, and the file-mode caller correctly clears `applyingRemote` when no programmatic scroll fires.

### Security

- **Manifest-driven plugin asset policy**: Plugin static assets are now restricted to a manifest-declared `.js` allowlist; lore documents are limited to `.md` files; uploaded PNG images are re-encoded server-side to strip embedded payloads. See the `codify-plugin-asset-security` change for the full policy.

## [0.7.0] - 2026-05-18

### Added

- **Reading-progress plugin**: Sync reading progress across devices with scroll position tracking, text anchor bookmarks, cross-chapter resume prompts, and conflict resolution. Supports importing from local-only mode, periodic background polling, and per-story retention policies. Eight configurable settings exposed on the plugin-settings page.
- **Template Editor**: Visual editor for Vento prompt templates accessible from the writer settings page. Features CodeMirror 6 with Vento syntax highlighting and auto-complete, three preview modes (default render, inline fixture, current pipeline), and covers `system.md`, plugin prompt fragments (read-only), and all three lore scopes (global / series / story). Saves are atomic with `.bak` backups; symlinked files are rejected.
- **Plugin settings for all built-in plugins**: Every built-in plugin (`dialogue-colorize`, `polish`, `response-notify`, `start-hints`, `thinking`, `user-message`) now has an `enabled` toggle and relevant configuration knobs on the reader's plugin-settings page. Changes take effect immediately without page reload. Display strip-tag rules remain active even when a plugin is disabled so historical content renders correctly.

### Changed

- Prompt Editor textareas auto-grow to fit content (minimum 3 lines, no upper bound). The reader chat input auto-fits on paste and draft restore while preserving manual resize.
- Template lint uses AST-based analysis for more accurate diagnostics and better error messages.
- Unsafe Vento expressions (`set`, `include`, raw JS) are now blocked consistently during save, lint, and runtime rendering.

### Removed

- Removed all `set` / `include` examples from `docs/prompt-template.md`. Equivalent patterns using named variables, `promptFragments`, or `getDynamicVariables()` are documented instead.

### BREAKING CHANGES

- **Plugin prompt fragment validation**: Plugins whose prompt fragments contain forbidden tokens (`set` / `/set` / `include` / raw `{{> ... }}` expressions) will fail to load entirely. Other plugins are not affected. **Migration**: replace `set`/`include` blocks with `getDynamicVariables()` or named variables in `promptFragments`. See [`docs/plugin-system.md`](docs/plugin-system.md#在-template-editor-中為唯讀read-only) for patterns.
- **Plugin fragments are read-only in Template Editor**: The Template Editor cannot save changes to plugin-owned prompt fragments. Plugin authors must edit fragment files in their own repository.

## [0.6.0] - 2026-05-10

### Added

- Helm chart for Kubernetes deployment under `helm/heart-reverie/`, with values for ingress, persistence, and resource limits.
- TOML-based theme system: themes ship as `themes/*.toml`, load through a FOUC-prevention bootstrap, and expose CSS custom properties (palette, page background, dialogue highlight) consumed across reader, writer, prompt-editor cards, and the plugin settings page; the bundled dark and light themes were redesigned (grayscale dark, yellow + grayscale light) and the writer's theme dropdown is sorted by priority.
- SPA tools menu in the reader with **Quick-Add** and **SillyTavern character-card import**, including required-field indicators, validation feedback, parser fixes, series-scope lore handling, and disabled-state styling for themed buttons.
- `sd-webui-image-gen` built-in plugin: image generation backed by sd-webui / Forge with manifest-driven settings, served images, x-action buttons, and a new dynamic `sd_webui_connected` Vento flag that gates `{{ create_image }}` injection so the prompt fragment is only added when the endpoint is actually reachable (2 s probe, 60 s TTL cache).
- Plugin settings API with combobox and multi-tag inputs, custom-route registration, image serving, x-actions support, and a dedicated plugin settings page that surfaces extended hook contexts.
- Writer chapter-action modes: **continue-last-chapter** and **polish-last-chapter** (with replace mode), plus a bundled `polish` plugin.
- Action-button hook lifecycle: plugin manifests can declare `actionButtons` and run them via `runPluginPrompt` with optional append-into-chapter behaviour.
- Context-compaction settings UI: `recentChapters` and `enabled` are now exposed and editable from the plugin settings page.
- Diagnostic logging and explicit error handling: previously swallowed `catch {}` blocks now capture error context across initialization, external API calls, and format conversion.
- Multi-message Vento prompt template with role-aware `{{ message "role" }}…{{ /message }}` blocks; `system.md` sections are wrapped in named XML tags for downstream tooling.
- LLM reasoning configuration env vars (`LLM_REASONING_ENABLED`, `LLM_REASONING_EFFORT`, `LLM_REASONING_OMIT`) and per-story overrides; reasoning content streams into a chapter `<think>` block.
- `LLM_MAX_COMPLETION_TOKENS` env var and per-story `maxCompletionTokens` override forwarded as `max_completion_tokens` on every upstream request.
- `GET /api/llm-defaults` exposes the resolved server-side LLM defaults so unset overrides display the value that will actually apply.
- OpenRouter app-attribution headers (`HTTP-Referer`, `X-OpenRouter-Title`, `X-OpenRouter-Categories`) sent on every chat request so HeartReverie appears in OpenRouter rankings.
- Bind-mounted plugin directory support in the dev container script for editing plugin sources without rebuilding the image.
- Forgejo cross-repo CI trigger: publishing the `latest` image dispatches a downstream Forgejo workflow to rebuild the plugins image; `FORGEJO_API_TOKEN` scope (`write:repository`) is documented in `docs/ci-cross-repo-trigger.md`.
- Branch-copy-images: branching a story now copies images and per-story config alongside chapters.
- Reserved platform system directory names so writer-created stories cannot collide with engine-internal paths.
- Sidebar is hidden during LLM streaming to eliminate flicker; sidebar panels are preserved across non-content rerenders.

### Changed

- `LLM_MAX_COMPLETION_TOKENS` is now optional with a `null` sentinel that means "do not send `max_completion_tokens`"; the prior implicit default has been removed.
- Prompt flow and intent tags clarified across `system.md`; the default theme is renamed to **浮心夜夢**.
- Build and dev scripts derive `PROJECT_DIR` and `PLUGINS_DIR` from the script location, and `scripts/podman-build-run.sh` is now executable by default.

### Removed

- **TLS support has been removed from the application container and Helm chart.** The server now only listens on plain HTTP (default port `8080`, previously `8443`). The `entrypoint.sh` script has been deleted; `scripts/serve.sh` and the `Containerfile` start `deno run` directly. The `HTTP_ONLY`, `CERT_FILE`, and `KEY_FILE` environment variables are no longer recognized. The Helm chart's top-level `tls.*` values, the `/certs` volume mount, and self-signed certificate generation have all been removed. **Operators are now responsible for terminating TLS at an upstream reverse proxy or Kubernetes Ingress controller.**
- **File System Access API reader mode and IndexedDB directory-handle persistence have been removed.** The reader now exclusively loads stories from the writer backend over HTTP / WebSocket.
- Dead `☰` hamburger button and the unused `mobileMenuOpen` ref removed from the reader header.

### Fixed

- Hardcoded accent colors replaced with CSS custom properties across the reader, writer, plugin settings page, prompt-editor message cards, and dialogue highlight; the palette CSS-variable hygiene sweep covers reader and plugin settings.
- Summary fragment renders chapter number through Vento with the canonical value (no more raw template artifacts).
- Sidebar watcher now uses text-only content comparison to prevent the panel-loss race triggered by reactive non-content updates.
- CSP allows `blob:` URLs in the `img-src` directive so generated previews load; the container is started with `--allow-ffi` so Sharp's native libvips bindings initialise instead of failing silently.
- Logger disables ANSI escape sequences when `stdout` is not a TTY.
- Container frontend build dependencies are aligned so reader/writer assets ship in the production image.
- Story-selector dropdown reliably populates the story list after reloading on a `/settings/*` page and navigating back to the reading layout.
- Prompt-editor toolbar action cluster wraps onto multiple right-aligned rows at narrow viewports instead of clipping the rightmost button past the viewport edge.

## [0.5.0] - 2026-05-02

### Added

- Plugin action buttons: plugin manifests can now declare an `actionButtons` array that surfaces clickable buttons in the reader between the usage panel and chat input, dispatching a frontend `action-button:click` hook to the owning plugin and able to call a new `runPluginPrompt` helper that streams the LLM with optional append-into-chapter behaviour. Includes a new authenticated `POST /api/plugins/:pluginName/run-prompt` route with WebSocket streaming, dedicated rate limit, atomic generation lock, and HTTP fallback.
- Chapter-jump boundary buttons (`⇇` / `⇉`) in the header that go to the first / last chapter, with disabled states at boundaries and Chinese tooltips.
- Mobile-responsive header at viewport widths ≤ 767 px (audited 360–767 px at default text scaling): hides the folder-name breadcrumb and the boundary-jump buttons, forces the header onto a single row without wrapping, and pins button text to a single line via `white-space: nowrap`.

### Changed

- Reader header tightened: replaced the `📂 選擇資料夾` button with the `📖` story-selector dropdown as the single entry point for loading folders / picking stories; the story-selector summary collapses to the `📖` glyph once a story is selected. Header buttons unified to consistent compact padding for a tighter bar.
- Story-selector route synchronization is now hosted in a detached effect scope at module lifetime, surviving component unmounts so that watcher disposal across navigations no longer breaks reactive state.
- Plugin-core spec hardened: `frontend.js` path requirement now uses a normative `SHALL` keyword.

### Fixed

- Story-selector dropdown story list no longer stays empty after the user reloads on a `/settings/*` page and navigates back to the reading layout. Picking a series now reliably triggers `fetchStories` and populates the story dropdown.
- Prompt-editor toolbar action cluster (`＋ 新增訊息`, `↻ 回復預設`, `儲存`, `預覽 Prompt`) wraps onto multiple right-aligned rows at narrow viewports instead of clipping the rightmost button past the viewport edge.
- Removed a dead `☰` hamburger button and the unused `mobileMenuOpen` ref from the header that did nothing on mobile.

## [0.4.0] - 2026-05-01

### Added

- Multi-message Vento prompt template: new `{{ message "role" }}…{{ /message }}` tag lets `system.md` emit a structured `ChatMessage[]` with `system` / `user` / `assistant` roles, replacing the previous single concatenated string and removing the implicit trailing user-turn append.
- Cards-mode Prompt Editor: per-message cards with role select, body textarea, reorder / duplicate / delete, insert-variable helper, raw-text fallback toggle with lossless cards↔raw round-trip, persistent lossy-strip warning, parser-error banner, and pre-save validity guard.
- LLM reasoning configuration: new `LLM_REASONING_ENABLED`, `LLM_REASONING_EFFORT` (`none`/`minimal`/`low`/`medium`/`high`/`xhigh`), and `LLM_REASONING_OMIT` env vars, plus per-story overrides; reasoning content streams into a chapter `<think>` block.
- `LLM_MAX_COMPLETION_TOKENS` env var and per-story `maxCompletionTokens` override sent as `max_completion_tokens` on every upstream request (default 4096).
- `GET /api/llm-defaults` exposes the resolved server-side LLM defaults to the settings page so unset overrides display the value that will actually apply.
- Dialogue-colorize built-in plugin: highlights paired dialogue quote runs via the CSS Custom Highlight API without mutating the rendered DOM.
- OpenRouter app-attribution headers (`HTTP-Referer`, `X-OpenRouter-Title`, `X-OpenRouter-Categories`) sent on every chat request so HeartReverie appears in OpenRouter rankings.
- Bind-mounted plugin directory support in the dev container script for editing plugin sources without rebuilding the image.

### Changed

- Backend prompt pipeline now consumes the template-emitted `ChatMessage[]` directly; preview endpoint returns `{ messages, fragments, variables, errors }`; `system.md` rewritten with `{{ message }}` blocks.
- SSTI whitelist hardened to reject any identifier starting with `__`, blocking side-channel access to internal render state.
- Streaming cancellation made reason-agnostic so mid-stream provider errors surface to the client correctly.
- `X-OpenRouter-Title` header sends the plain ASCII project name to render legibly in OpenRouter rankings.
- Refined scenario prompt structure for character lore and tightened plugin prompt wording for zh-TW conventions.

### Fixed

- Prompt-editor textarea and preview pane now scroll independently instead of sharing one viewport.
- Plugin sidebar no longer disappears after reload or edit-cancel.
- Settings "back to reading" button uses the destination-driven route instead of `router.back()`, avoiding navigation loops.
- `usePromptEditor-preview` test renamed unused init param to silence unused-parameter warnings.

## [0.3.0] - 2026-04-19

### Added

- Added chapter editing (`PUT /api/stories/:series/:name/chapters/:number`), rewind (`DELETE /api/stories/:series/:name/chapters/after/:number`), and branching (`POST /api/stories/:series/:name/branch`) with atomic writes, generation-time conflict protection (HTTP 409), usage pruning, and branch copy of chapter/lore data.
- Added story export in Markdown/JSON/plain text via `GET /api/stories/:series/:name/export`, with merged plugin strip-tag processing so exports match reader-visible content.
- Added per-story token usage tracking to `_usage.json`, `GET /api/stories/:series/:name/usage`, and WebSocket `chat:done` payloads; added frontend `UsagePanel` summary and recent records table.
- Added per-story LLM override settings via `_config.json`, new `GET/PUT /api/:series/:name/config`, and a dedicated `/settings/llm` page with per-field override toggles.
- Added plugin runtime capabilities: activated backend `response-stream` hook dispatch, expanded frontend hooks (`chat:send:before`, `chapter:render:after`, `story:switch`, `chapter:change`), and enriched `DynamicVariableContext` with runtime message/chapter fields.
- Added state plugin chapter-delivery support across HTTP/WebSocket chapter payloads, including `stateDiff` propagation, resend/edit/rewind state artifact cleanup, and branch-copy support for state files.
- Added Codecov coverage workflow and Deno coverage tasks (`test:backend:coverage`, `coverage:summary`, `coverage:lcov`) for CI reporting.
- Added README badges for CI status, coverage, release, and license.

### Changed

- Renamed `.yml` files and references to `.yaml` across workflows, docs, tests, and related config paths.

### Fixed

- Fixed release note Podman pull command owner interpolation so generated pull instructions resolve to the correct image path.

## [0.2.0] - 2026-04-18

### Added

- Plugin CSS injection: new `frontendStyles` manifest field for declaring plugin CSS files, injected as `<link>` elements before JS modules load
- Toast notification system: `useNotification` composable with 3 channels (in-app/system/auto), position-grouped rendering, and auto-dismiss timers
- Response-notify built-in plugin: notifies on LLM completion (auto channel when tab hidden, in-app when visible)
- Chat input persistence: textarea content saved via sessionStorage per story, restored on component init
- Structured audit logging: JSON logging with log rotation, correlation IDs, configurable levels via `LOG_LEVEL` and `LOG_FILE` environment variables; replaces all raw console output
- Plugin logging API: structured `PluginRegisterContext` with scoped logger and automatic plugin attribution for backend hooks
- LLM request/response file logging: dedicated JSONL log capturing full request payloads and responses, controlled by `LLM_LOG_FILE` environment variable (default: `playground/_logs/llm.jsonl`)
- Batch chapter loading endpoint: `GET /chapters?include=content` returns all chapter contents in a single response, eliminating N+1 HTTP requests during story loading
- Podman deployment script (`scripts/podman.sh`): builds base and plugins images, replaces existing container, and starts the app with environment variables

### Changed

- Rate limits relaxed: global 60→300, auth 10→30, chat 10→30, preview-prompt 10→60 requests per minute (previous limits were too restrictive for single-user HTTP fallback polling)
- Frontend now uses the batch endpoint for initial story loading (1 request instead of N+1)
- `serve.sh` moved to `scripts/` directory with updated path resolution
- External plugin specs moved to HeartReverie_Plugins repository
- Agent skills directory moved from `skills/` to `.agents/skills/`
- `PLUGIN_DIR` environment variable exported in `serve.sh` for external plugin loading
- Major dependency upgrades: marked 15→18, TypeScript 5→6, Vite 6→8, Tailwind CSS 3→4 (CSS-first config), vue-tsc 2→3, vitest 3→4, @vitejs/plugin-vue 5→6

### Fixed

- Batch chapter loading: rebuilt `reader-dist/` to match source code — stale build was serving old N+1 fetch loop instead of the batch endpoint

## [0.1.0] - 2026-04-16

Initial public release of **HeartReverie 浮心夜夢** — an AI-driven interactive fiction engine built around file-based workflows and a plugin system.

### Added

- AI-driven interactive fiction engine: Hono backend (Deno/TypeScript) streaming LLM responses to Markdown chapter files via any OpenAI-compatible API
- Vue 3 + TypeScript SPA frontend with Vue Router, Tailwind CSS, and a dark-red reading theme
- Plugin system with five extension points: prompt injection (`promptFragments`), prompt tag stripping (`promptStripTags`), display tag stripping (`displayStripTags`), backend lifecycle hooks (`backendModule`), and frontend rendering modules (`frontendModule`)
- Lore Codex system: three-scope (global/series/story) file-based world-building knowledge base with YAML frontmatter tags and automatic Vento template variable injection
- WebSocket streaming for real-time LLM chat and chapter content updates; HTTP fallback when WebSocket is unavailable
- Stop-generation (abort) support: cancels an in-flight LLM request and preserves partial chapter content
- Built-in plugins: `context-compaction` (tiered chapter context assembly), `thinking` (collapsible `<thinking>/<think>` blocks), `user-message` (user message lifecycle), `start-hints` (first-round guidance), `imgthink` (strip imgthink display tags)
- `heartreverie-create-plugin` Copilot agent skill for guided plugin scaffolding
- Passphrase authentication gate for all API endpoints (timing-safe comparison)
- Rate limiting: 60 req/min global, 10 req/min for auth/chat/preview endpoints
- Server-side prompt file persistence with Vento template preview
- Configurable LLM sampling parameters via `LLM_*` environment variables (temperature, top-k, top-p, repetition penalty, etc.)
- Configurable background image via `BACKGROUND_IMAGE` environment variable
- Settings page with sidebar navigation for prompt editing and lore codex management
- Lore Codex CRUD UI and API routes under `/api/lore/`
- Series and story selection UI with server-side listing
- `HTTP_ONLY=true` mode for reverse-proxy and Kubernetes deployments
- Auto-generated self-signed TLS certificates on first run
- Regex pattern support in plugin `stripTags` manifest fields
- Containerfile with Deno-only multi-stage build; published to GHCR at `ghcr.io/jim60105/heartreverie:latest`
- GitHub Actions CI, multi-arch container publish (GHCR/DockerHub/Quay.io), and release workflows

### Changed

- Frontend completely rewritten as a Vue 3 + TypeScript SPA (replaced vanilla JS)
- Backend migrated to TypeScript with the Hono framework
- Project restructured into `writer/` (backend), `reader-src/` (frontend source), `reader-dist/` (built output), `plugins/`, and `tests/`
- `serve.zsh` replaced by portable Bash `serve.sh`; startup unified into `entrypoint.sh`
- Frontend build tooling migrated from npm/Node.js to Deno-native (`deno.json` imports)
- Environment variables renamed from `OPENROUTER_*` to `LLM_*` for provider-agnostic configuration
- Container default UID changed to 1000 with explicit POSIX file permissions for OpenShift compatibility
- Lore Codex storage restructured to co-located `_lore/` directories (global, series-level, story-level)
- Plugin `frontend-strip` hook replaced by declarative `displayStripTags` manifest field
- Startup scripts unified: `entrypoint.sh` handles TLS cert generation, dev and production launch

### Fixed

- Path traversal prevention: `safePath()`, `isPathContained()`, and `isValidParam()` enforce directory boundaries across all routes
- Dual-stack IPv4+IPv6 listening enabled by default
- TLS certificate generation added to container final stage via OpenSSL
- Various frontend rendering issues: sidebar clearing on story switch, prompt editor persistence, favicon restoration, DOMPurify ordering


---

[Unreleased]: https://github.com/jim60105/HeartReverie/compare/v1.0.2...HEAD
[1.0.2]: https://github.com/jim60105/HeartReverie/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/jim60105/HeartReverie/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/jim60105/HeartReverie/compare/v0.14.0...v1.0.0
[0.14.0]: https://github.com/jim60105/HeartReverie/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/jim60105/HeartReverie/compare/v0.12.1...v0.13.0
[0.12.1]: https://github.com/jim60105/HeartReverie/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/jim60105/HeartReverie/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/jim60105/HeartReverie/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/jim60105/HeartReverie/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/jim60105/HeartReverie/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/jim60105/HeartReverie/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/jim60105/HeartReverie/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/jim60105/HeartReverie/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/jim60105/HeartReverie/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/jim60105/HeartReverie/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/jim60105/HeartReverie/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/jim60105/HeartReverie/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/jim60105/HeartReverie/releases/tag/v0.1.0
