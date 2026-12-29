# Design

## Context

- `performLlmFetch()` in `writer/lib/chat-llm-fetch.ts` puts up to 2000 characters of the error body into the `ChatError`, and `translateChatError()` in `writer/lib/chat-error-translate.ts` returns it as `detail`. For anything that is no `ChatError` it returns a fixed text.
- The tests "chat routes" in `tests/writer/routes/chat_test.ts` (`detail` contains `Invalid API key`) and "unexpected: non-ChatError → 500 with fallbackDetail" in `tests/writer/lib/chat_error_translate_test.ts` cover both cases.
- `verifyPassphrase()` answers with 503 while `PASSPHRASE` is unset or empty. `README.md`, `docs/`, `AGENTS.md` and the Helm chart already call it required.

## Goals / Non-Goals

**Goals:** the specs and the shipped example agree with the server.

**Non-Goals:** changing what the server forwards, its limit of 2000 characters, or the need for a passphrase. The user decided to keep all of them.

## Decisions

**Replace the requirement.** Its scenario "LLM error is sanitized" is wrong, and a changed requirement cannot drop a scenario. The delta removes "Error response sanitization" and adds "Error details in responses", which refers to "Upstream error diagnostics and app attribution" and "Mid-stream provider error detection" for the details.

**Edit the purpose of `passphrase-gate` directly.** A delta cannot change `## Purpose`, so this is a task of its own.

**Use neutral words in the changelog for the restrictions.** An entry says what is accepted now.

**Corrections to the patch below.** The files contain these changes, which the patch does not contain:

- The comment in `.env.example` speaks of all other API requests, because the server still delivers the pages and assets of the reader.
- Three entries are new: `#` and `-` have to touch the braces of a tag, the template editor reports refused tags first, and a resend that is stopped or fails no longer keeps its text. The proposal of `restore-chapter-after-failed-resend` marks the last one as breaking.
- The entry about the resend names the content filter and the token limit.
- The entry about unreadable settings covers every file that cannot be read, and names `settingsUnreadable` and `saveSettings()`.
- The entry about masking speaks of top-level fields, and of the saved value: after a save, the frontend still gets the value that the user has just typed.
- The entries about filters and names mention the prompt file of a plugin action, which is checked only when the action runs.
- The entry about names adds `echo`, and the entry about the themes no longer names `GET` alone, because `HEAD` stays public too.

### Human review

A maintainer reads the comment in `.env.example` and the new entries in `CHANGELOG.md`. The entries are in English, like the rest of the file.

### Patch: docs

````diff
diff --git a/.env.example b/.env.example
index 7830662..b628d1c 100644
--- a/.env.example
+++ b/.env.example
@@ -61,8 +61,9 @@ LLM_API_KEY=your-api-key-here
 # terminate TLS at an upstream proxy or ingress controller.
 # PORT=8080
 
-# API authentication passphrase. When set, all /api/ requests must
-# include a matching X-Passphrase header. Leave unset for open access.
+# API authentication passphrase (required). Requests to /api/ must carry a
+# matching X-Passphrase header; only the theme list and the themes are public.
+# While it is unset or empty, the server answers every other request with 503.
 PASSPHRASE=your-passphrase-here
 
 # ── Themes ───────────────────────────────────────────────────────
diff --git a/CHANGELOG.md b/CHANGELOG.md
index eb7973b..c4307bf 100644
--- a/CHANGELOG.md
+++ b/CHANGELOG.md
@@ -10,6 +10,8 @@ and this project adheres to [Semantic Versioning](https://semver.org/).
 ### Added
 
 - **The prompt preview points out misspelled variables.** A variable that does not exist renders as empty text without an error. When its name nearly matches an existing one, the preview now names both, and the server logs a warning whenever it renders the prompt. The prompt does not change and no request is blocked. A variable without a similar name causes no hint, because its plugin may just not be installed; neither does a variable that the template tests with `if`. In the response of `POST /api/stories/:series/:name/preview-prompt`, the list `misspelledVariables` replaces `errors`, which was always empty, and the placeholder `variables.scenario` is gone.
+- **Unreadable plugin settings can be set aside.** When the saved settings of a plugin cannot be read, its settings page offers to keep the old file as `config.json.bak-<time>` and to continue with the defaults. Your old values stay in that file. For plugin and client authors, this is `POST /api/plugins/:name/settings/set-aside`.
+- **`POST /api/stories/:series/:name/chat/resend` replaces the last chapter.** It takes the same request as `/chat` and builds the prompt without the last chapter, which it replaces only when the generation completes.
 
 ### Changed
 
@@ -41,9 +43,18 @@ and this project adheres to [Semantic Versioning](https://semver.org/).
 - **BREAKING: strip-tag patterns follow their own flags.** The reader, the prompt and the story export used to match every pattern in `promptStripTags` and `displayStripTags` without regard to letter case, whatever its flags said, and `m` and `s` had no effect. Now the flags `i`, `m` and `s` apply to the pattern that declares them. A pattern without `i` is therefore case-sensitive: `/<Task>.*?<\/Task>/g` in your own plugin no longer removes `<task>`, and `/<Task>.*?<\/Task>/gi` still does. A pattern with another or a repeated flag is skipped with a warning. So is a pattern with a numbered back-reference such as `\1`, even where it used to work; use a named group instead, for example `/<(?<tag>a|b)>[\s\S]*?<\/\k<tag>>/g`. Plain tag names still ignore case.
 - **Ten colour and font properties no longer have an effect in themes.** The plugin settings page, the template editor and the code editor used to read `bg-warning`, `border-warning`, `text-warning`, the same three names for `info` and `error`, and `font-monospace`. No built-in theme declares them, and the pages now use the fixed values that were visible before. If your own theme declares one of these names, it loses that effect.
 - **The container image contains only the script that it can run.** `bun run introspect:hooks` still works inside the container; the development scripts in `/app/scripts/` are gone. Run those from a checkout.
+- **BREAKING: prompt templates accept only a fixed list of filters.** After `|>` you can use `empty`, `escape`, `unescape`, `trim`, `trimStart`, `trimEnd`, `toUpperCase` and `toLowerCase`. A saved custom template with another filter is refused, and the error names the filter and the allowed ones. A lore passage with one can no longer be saved, and an existing one goes into the prompt as plain text. An external plugin whose fragment uses another filter does not load. The default prompt uses no filter. The code editor now offers the same list, and the template editor no longer reports `trim` as an unknown variable.
+- **BREAKING: prompt templates can use only names that belong to them.** A variable such as `{{ user_input }}` and the tags `{{ if }}`, `{{ for }}` and `{{ message }}` no longer accept a name that JavaScript or the server already uses, such as `process`, `prompt`, `constructor` or `it`. A loop variable cannot have such a name either; rename it if your template has one. The error names the refused name, and a refused template, lore passage or plugin fragment is treated in the same way as one with a filter that is not allowed. `{{ if true }}`, `{{ if false }}`, `{{ break }}` and `{{ continue }}` still work. If you write plugins, choose other names for the variables that you provide, and let them contain only data: a loop no longer calls a function.
+- **BREAKING: only reading the themes works without the passphrase.** `GET /api/themes` and `GET /api/themes/:id` stay public. Every other request below `/api/themes` now needs the passphrase, like the rest of the API.
+- **BREAKING: `GET /api/plugins` masks write-only settings.** A field that the plugin declares as `writeOnly`, such as a password, is now `null` in the list, as it already was in `GET /api/plugins/:name/settings`. If your plugin needs such a value, use it in the backend; its frontend no longer receives it.
+- **BREAKING: plugin settings that cannot be read are no longer overwritten.** While `config.json` exists but is damaged, the plugin runs with its defaults, the reader shows a notification, and reading or saving the settings through the API answers 409. Saving used to replace the file, and the old values were lost.
 
 ### Fixed
 
+- **A failed resend no longer deletes the last chapter.** Resending used to delete the chapter first, so an error, a lost connection or a click on Stop left you without it. The old chapter and its state now come back unless the new one is complete, even after a crash of the server. An answer that ends without the mark that the provider sends at its end counts as incomplete here. If you stop a resend, the text generated so far is discarded. Resending in a story without chapters now works like sending.
+- **A refused external plugin no longer disables the built-in one.** When an external plugin replaced a built-in one of the same name and its backend module or its fragments turned out to be unusable, neither of them was loaded. The built-in plugin now stays loaded, and the log says so.
+- **The preview in the prompt editor shows your unsaved changes.** It used to show the saved template. It now renders the text in the editor together with the text of the chat input, without saving either, and a button updates it after further changes. When a tag is not allowed, the preview names it.
+- **`.env.example` no longer promises open access.** It said that you could leave `PASSPHRASE` unset, but the server then refuses the API requests with 503. The passphrase is required.
 - **The connection no longer breaks after one minute.** The server closed the WebSocket 60 seconds after you opened a story, and a generation that took longer than a minute could be cut off in the middle. An open story, a running generation or a running plugin action now keeps the connection. A connection without any of these is still closed after 60 seconds.
 - **Plugin settings survive a failed save.** An error used to replace the whole form, together with your edits. It now appears as a notification, also when you have already left the page, and the edits stay. When the saved settings cannot be loaded, the page now says so instead of showing an empty form, and a reset that fails for this reason reports it and keeps your edits. Resetting the form clears its validation messages, and a late answer no longer brings back an error of the discarded edit.
 - **Actions in plugin settings load the option lists again.** With `reloadOptionsOnSuccess`, a plugin asks for the options of its fields to be fetched again after a successful action, such as a connection test. Since the redesign of the settings form this did nothing. Your edits stay.
diff --git a/openspec/specs/passphrase-gate/spec.md b/openspec/specs/passphrase-gate/spec.md
index f39cb11..e466a60 100644
--- a/openspec/specs/passphrase-gate/spec.md
+++ b/openspec/specs/passphrase-gate/spec.md
@@ -2,7 +2,7 @@
 
 ## Purpose
 
-Optional passphrase-based access control module that protects the application behind a shared secret, with server-side middleware enforcement and a frontend unlock overlay.
+Passphrase-based access control that protects the application behind a shared secret, with server-side middleware enforcement and a frontend unlock overlay. The passphrase is required: without one the server refuses the protected API routes.
 
 ## Requirements
 
````
