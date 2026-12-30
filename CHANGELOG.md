# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **The prompt preview points out misspelled variables.** A variable that does not exist renders as empty text without an error. When its name nearly matches an existing one, the preview now names both, and the server logs a warning whenever it renders the prompt. The prompt does not change and no request is blocked. A variable without a similar name causes no hint, because its plugin may just not be installed; neither does a variable that the template tests with `if`. In the response of `POST /api/stories/:series/:name/preview-prompt`, the list `misspelledVariables` replaces `errors`, which was always empty, and the placeholder `variables.scenario` is gone.
- **Unreadable plugin settings can be set aside.** When the saved settings of a plugin cannot be read, its settings page offers to keep the old file as `config.json.bak-<time>` and to continue with the defaults. Your old values stay in that file. For plugin and client authors, this is `POST /api/plugins/:name/settings/set-aside`.
- **`POST /api/stories/:series/:name/chat/resend` replaces the last chapter.** It takes the same request as `/chat` and builds the prompt without the last chapter, which it replaces only when the generation completes.

### Changed

- **`.env` values are taken literally.** When the server loads `.env` from its working directory, it no longer expands `$VAR` or `${VAR}` in unquoted values, so a passphrase or key that contains `$` now works without quoting. If your file relied on expansion, write the full value. In double-quoted values `\n` is still a line break, but `\t` and `\r` are no longer converted; `\"` keeps its backslash, so use single quotes around a value that contains a double quote. A multi-line value keeps a line break next to its quotes. Backticks around a value now act as quotes. Variables passed with `--env-file`, Helm or an orchestrator are not affected.
- **BREAKING: the engine runs on Bun instead of Deno.** The container image now contains Bun 1.4.4. The switch itself does not change stories, prompts, settings, environment variables, the HTTP and WebSocket APIs or the plugin manifest; other entries describe separate changes to them. If you use the plugin image, update it together with the core image, because older plugins do not load on the new engine. To go back, deploy the previous tags of both images; your data needs no conversion.
- **BREAKING: development uses `bun install` and `bun run <script>`.** They replace `deno task <task>`, and `scripts/serve.sh` and `scripts/podman-build-run.sh` need Bun. The formatter and the linter are now Biome, which `bun install` installs, so Deno is no longer needed.
- **BREAKING: backend plugins can no longer use the `Deno` global.** A plugin that calls it while it loads is skipped with an error in the log; the other plugins still load. A plugin that calls it only in a hook or a route loads and then fails when that code runs, so a clean start is no proof that it works. Use the `node:` modules instead:

  | Before | Now |
  | --- | --- |
  | `Deno.readTextFile(path)` | `fs.readFile(path, "utf8")` from `node:fs/promises` |
  | `Deno.readTextFileSync(path)` | `readFileSync(path, "utf8")` from `node:fs` |
  | `Deno.readFile(path)` | `fs.readFile(path)` |
  | `Deno.writeTextFile(path, text)`, `Deno.writeFile(path, bytes)` | `fs.writeFile(path, data)`; `{ append: true }` becomes `{ flag: "a" }` |
  | `Deno.open(path, { read: true })` | `fs.open(path, "r")` |
  | `Deno.mkdir(path, options)` | `fs.mkdir(path, options)` |
  | `Deno.readDir(path)` | `await fs.readdir(path, { withFileTypes: true })`; `entry.isFile` and `entry.isDirectory` become methods |
  | `Deno.stat(path)` | `fs.stat(path)`; `isFile` and `isDirectory` become methods |
  | `Deno.rename(from, to)` | `fs.rename(from, to)` |
  | `Deno.remove(path, options)` | `fs.rm(path, options)`, or `fs.rmdir(path)` for an empty directory |
  | `err instanceof Deno.errors.NotFound` | `err.code === "ENOENT"` |
  | `Deno.env.get(name)` | `process.env[name]` |
  | `Deno.cwd()` | `process.cwd()` |
  | `Deno.resolveDns(host, "A")` | `dns.resolve4(host)` from `node:dns/promises` |

- **BREAKING: the engine no longer provides or downloads packages for backend plugins.** A plugin that imports packages needs its own `package.json` and has to be installed with `bun install` in its directory, or in a directory above it. `jsr:` and `npm:` specifiers still work, but only for installed packages, and the version in the specifier is ignored; if the plugin has no copy, the engine's own one is used when it has the package. Bare names such as `@std/path` or `@std/yaml` are no longer mapped by the engine and only resolve from the plugin's location. `@std/path`, `@std/crypto` and `@std/dotenv` are not part of the engine at all; `node:path` and `node:crypto` cover most uses.
- **Plugin routes see less in `c.env`.** For the peer address it holds only `remoteAddr.hostname`; the port, the transport and `completed` are gone.
- **Requests from backend plugins end after about six minutes without data.** Bun's `fetch` aborts a request that receives nothing for that long with a `TimeoutError`; Deno has no such limit. The engine turns the limit off for its own model requests, but not for requests that a plugin sends. If your plugin calls a slower service, such as image generation, pass `timeout: false` together with your own limit, for example `signal: AbortSignal.timeout(15 * 60 * 1000)`.
- **BREAKING: strip-tag patterns follow their own flags.** The reader, the prompt and the story export used to match every pattern in `promptStripTags` and `displayStripTags` without regard to letter case, whatever its flags said, and `m` and `s` had no effect. Now the flags `i`, `m` and `s` apply to the pattern that declares them. A pattern without `i` is therefore case-sensitive: `/<Task>.*?<\/Task>/g` in your own plugin no longer removes `<task>`, and `/<Task>.*?<\/Task>/gi` still does. A pattern with another or a repeated flag is skipped with a warning. So is a pattern with a numbered back-reference such as `\1`, even where it used to work; use a named group instead, for example `/<(?<tag>a|b)>[\s\S]*?<\/\k<tag>>/g`. Plain tag names still ignore case.
- **Ten colour and font properties no longer have an effect in themes.** The plugin settings page, the template editor and the code editor used to read `bg-warning`, `border-warning`, `text-warning`, the same three names for `info` and `error`, and `font-monospace`. No built-in theme declares them, and the pages now use the fixed values that were visible before. If your own theme declares one of these names, it loses that effect.
- **The container image contains only the script that it can run.** `bun run introspect:hooks` still works inside the container; the development scripts in `/app/scripts/` are gone. Run those from a checkout.
- **BREAKING: prompt templates accept only a fixed list of filters.** After `|>` you can use `empty`, `escape`, `unescape`, `trim`, `trimStart`, `trimEnd`, `toUpperCase` and `toLowerCase`. A saved custom template with another filter is refused, and the error names the filter and the allowed ones. A lore passage with one can no longer be saved, and an existing one goes into the prompt as plain text. An external plugin whose fragment uses another filter does not load. A plugin action whose prompt file uses one fails when you run it. The default prompt uses no filter. The code editor now offers the same list, and the template editor no longer reports `trim` as an unknown variable.
- **BREAKING: prompt templates can use only names that belong to them.** Output tags such as `{{ user_input }}` and the tags `{{ if }}`, `{{ for }}` and `{{ message }}` no longer accept a name that JavaScript, the server or the template engine already uses, such as `process`, `prompt`, `constructor`, `it` or `echo`. A loop variable cannot have such a name either; rename it if your template has one. The error names the refused name, and a refused template, lore passage, plugin fragment or prompt file of a plugin action is treated in the same way as one with a filter that is not allowed. `{{ if true }}`, `{{ if false }}`, `{{ break }}` and `{{ continue }}` still work. If you write plugins, choose other names for the variables that you provide, and let them contain only data: a loop no longer calls a function.
- **BREAKING: `#` and `-` in template tags have to touch the braces.** The template engine never treated `{{ # note }}` as a comment or `{{ - user_input }}` as a tag that trims whitespace. Both are now refused, like a filter that is not allowed. Write `{{# note #}}` and `{{- user_input }}`.
- **The template editor reports refused tags first.** While a template contains tags that are not allowed, the editor and `POST /api/templates/lint` report only these. Nested `{{ message }}` blocks, unknown variables and other problems appear after you have corrected them. The error for a wrong role in `{{ message }}` now lists the allowed roles.
- **BREAKING: below `/api/themes`, only reading is public.** The list `/api/themes` and each theme at `/api/themes/:id` can still be read without the passphrase. Every other request there now needs it, like the rest of the API.
- **BREAKING: `GET /api/plugins` masks write-only settings.** A top-level field that the plugin declares as `writeOnly`, such as a password, is now `null` in the list, as it already was in `GET /api/plugins/:name/settings`. If your plugin needs such a value, use it in the backend, because its frontend can no longer read the saved one. `getSettings()` in the frontend returns `null` for such a field, too, even right after you have saved a new value.
- **BREAKING: plugin settings that cannot be read are no longer overwritten.** While `config.json` exists but is damaged or cannot be read, the plugin runs with its defaults, the reader shows a notification, and reading or saving the settings through the API answers 409. `GET /api/plugins` marks the plugin with `settingsUnreadable`, and `saveSettings()` in a backend plugin throws an error. Saving used to replace the file, and the old values were lost.
- **BREAKING: a resend that you stop or that fails no longer keeps its text.** The old chapter comes back instead. Sending and continuing still keep the text generated so far.
- **BREAKING: a plugin with a wrong type in its manifest is refused.** `backendModule` and `frontendModule` have to be strings. `promptFragments` and `parameters` have to be lists of objects, with a string `name` for each parameter and only strings as `file` and `variable` of a fragment. If one of your own plugins no longer loads, the log names its directory and the field.
- **BREAKING: `HEARTREVERIE_READER_ONLY=1` makes the server read-only.** It used to hide only the plugin settings. Now the server refuses every request that changes stories, settings, templates or lore, or that starts a generation or a plugin action, including requests to plugins, and the reader says why. Reading, exporting, the prompt preview and the template check still work. The server no longer saves the reading progress, and a position saved earlier stays as it is. If you set the variable and still want to write, remove it. Without the variable nothing changes.

### Fixed

- **A failed resend no longer deletes the last chapter.** Resending used to delete the chapter first, so an error, a lost connection or a click on Stop left you without it. The old chapter and its state now come back unless the new one is complete, even after a crash of the server. The new one counts as incomplete when the content filter of the provider cuts it off, or when it ends without the mark that the provider sends at the end of an answer. An answer that reaches the token limit counts as complete. Resending in a story without chapters now works like sending.
- **A refused external plugin no longer disables the built-in one.** When an external plugin replaced a built-in one of the same name and its backend module or its fragments turned out to be unusable, neither of them was loaded. The built-in plugin now stays loaded, and the log says so.
- **The preview in the prompt editor shows your unsaved changes.** It used to show the saved template. It now renders the text in the editor together with the text of the chat input, without saving either, and a button updates it after further changes. When a tag is not allowed, the preview names it.
- **`.env.example` no longer promises open access.** It said that you could leave `PASSPHRASE` unset, but the server then refuses the API requests with 503. The passphrase is required.
- **The connection no longer breaks after one minute.** The server closed the WebSocket 60 seconds after you opened a story, and a generation that took longer than a minute could be cut off in the middle. An open story, a running generation or a running plugin action now keeps the connection. A connection without any of these is still closed after 60 seconds.
- **Plugin settings survive a failed save.** An error used to replace the whole form, together with your edits. It now appears as a notification, also when you have already left the page, and the edits stay. When the saved settings cannot be loaded, the page now says so instead of showing an empty form, and a reset that fails for this reason reports it and keeps your edits. Resetting the form clears its validation messages, and a late answer no longer brings back an error of the discarded edit.
- **Actions in plugin settings load the option lists again.** With `reloadOptionsOnSuccess`, a plugin asks for the options of its fields to be fetched again after a successful action, such as a connection test. Since the redesign of the settings form this did nothing. Your edits stay.
- **Plugin settings show a saved choice that is no longer offered.** In a menu or a list of checkboxes, a saved value that is missing from the available options, such as a deleted model, was invisible but still in use. It now stays visible until you replace or remove it.
- **The chat tells you why a prompt template fails.** When the template could not be rendered, sending, resending and continuing only showed 「發送失敗」 or a similar message. A card below the input field now also gives the reason, with the file, the tags that are not allowed, the line and a suggestion where they are known. The file name in this card, which chapters can show as well, is now readable in the light theme.
- **The template editor reports fewer variables as unknown by mistake.** It no longer warns about a lore tag that the story does not use, unless the name nearly matches an existing one, about a name that the template tests with `if`, or about a name inside a comment. It now does warn about `chapter_number` in the prompt template, because only the fragments of plugins receive this variable.
- **The settings of a built-in plugin follow its own schema.** When an external plugin of the same name was refused because of its `hooks`, the built-in plugin stayed loaded, but its settings could follow the rules of the refused plugin, for example its schema version, and then not be saved. An external plugin that replaces a built-in one no longer keeps the settings rules of that one either.
- **One faulty strip-tag pattern no longer breaks the others.** A pattern that refers to a named group it does not contain, such as `\k<tag>` without `(?<tag>…)`, made all patterns fail as soon as another one had a named group. It is now skipped with a warning.
- **The template editor saves a prompt file whose name contains a backslash.** With such a `PROMPT_FILE`, saving failed with an error.
- **The documentation names the directory from which the default prompt reads characters.** The page about the lore codex used `_lore/characters/`, but the shipped `system.md` reads `lore_character`. If you followed the page, your characters may be missing from the default prompt. Add the tag `character` to these passages, or rename the directory to `_lore/character/`. If your own template reads `lore_characters`, change that name after renaming the directory.
- **`scripts/podman-build-run.sh` ignores the port and the main directories from `.env`.** `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` describe the host, but their values used to reach the container. The server then stopped at startup, could not be reached, or ran without the external plugins. The script now sets the values of the container. It also replaces absolute host paths in `THEME_DIR`, `PROMPT_FILE`, `LOG_FILE` and `LLM_LOG_FILE` with the default paths of the container and tells you so.
- **Saving works for files that another user ID owns, as long as the server may write them.** When a lore passage or the prompt template had been created under another user ID, as can happen on OpenShift, saving it failed with an error, because only the owner may change the permissions of a file. Version 0.14.0 also left the file empty. The text is now saved, and the server logs a warning if it cannot set the permissions to 664.
- **Lore requests for a directory get a clear answer.** Reading or deleting a path that is a directory returns 404, and saving over one returns 409, instead of 500. Deleting an empty directory no longer removes it. The template editor gets the same answers when it reads or saves a template.
- **The settings of two plugins no longer mix.** When you opened another plugin before the settings of the first had arrived, the page could show the settings of the first and save them for the second. An edit just before the switch could validate the wrong plugin or block the save button of the other one. Edits that you make while a save is running now stay marked as unsaved.
- **Plugin settings that contain a list take effect when you save them.** The reader kept the old settings of such a plugin, for example `dialogue-colorize`, until you reloaded the page.
- **The template editor no longer requests a preview after it is closed.**
- **The quick start works with rootless Podman.** The commands in the README now create the story directory and map your user ID, so the server can write to it.
- **`scripts/serve.sh` runs from any checkout.** It no longer expects the project in `~/repos/HeartReverie`, and it respects `PORT`, `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` from your shell.
- **A branch no longer contains a half-written chapter.** While a story is being generated, "從此分支" is refused with a message, like editing. While the copy runs, that story refuses new generations, changes to its chapters and a second branch.
- **A template with many unclosed tags no longer blocks the server.** Checking a long text with thousands of `{{` and no `}}` took seconds, and nothing else was answered meanwhile. The check now needs a few milliseconds and accepts and refuses the same templates as before.
- **Failed requests say why.** When sending, resending or continuing fails, the reason from the server follows the message, for example the answer of a provider that refused the request.
- **The prompt editor no longer hides a failed save.** It shows the reason and the refused expressions, and your edits stay. When restoring the default template fails, it says so as well and no longer drops your edits.
- **A broken plugin no longer keeps the server from starting.** A wrong field in `plugin.json` or an error while the plugin registers its routes used to end the start. Now the server refuses that plugin, or disables only its routes, says so in the log and starts with everything else. When it refuses an external plugin, a built-in one of the same name stays loaded.
- **A settings page stays open when you load another story.** Loading a story from the header could throw you out of the settings or the tools and into a chapter.

### Security

- **Clients without the passphrase can no longer use up the WebSocket connections.** Every plain request to `/api/ws` took one of the connections, 256 by default, until the server was restarted, and silent connections held theirs for 30 seconds. Now only open connections count, and when all are taken, a new connection replaces the oldest one that has not authenticated. The server also closes connections that send a message larger than 1 MiB or leave more than 1 MiB of answers unread, so clients without the passphrase can occupy far less memory.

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

[Unreleased]: https://github.com/jim60105/HeartReverie/compare/v0.14.0...HEAD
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
