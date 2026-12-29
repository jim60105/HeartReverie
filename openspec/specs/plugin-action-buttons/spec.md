# plugin-action-buttons Specification

## Purpose
Defines how plugins contribute interactive action buttons to the reader UI — the `actionButtons` manifest field and its validation, the `GET /api/plugins` payload, the `PluginActionBar` component, the plugin run-prompt backend route and its write modes, and the bundled `polish` plugin.

## Requirements

### Requirement: Action button manifest field

Plugins SHALL declare an optional `actionButtons` array in `plugin.json`. Each entry SHALL be an `ActionButtonDescriptor` with a required `id`, a required `label`, optional `icon` and `tooltip`, an optional finite `priority` (default 100, lower first), and an optional `visibleWhen` of `"last-chapter-backend"` or `"backend-only"` (default `"last-chapter-backend"`). The loader SHALL validate every entry and drop invalid or duplicate ones with a logged warning while the rest of the plugin loads.

#### Scenario: descriptor field constraints are enforced

- **WHEN** the loader validates an `ActionButtonDescriptor`
- **THEN** `id` SHALL match `^[a-z0-9-]+$` and be unique within the plugin, `label` SHALL be 1..40 characters after trim, `icon` SHALL be an optional short emoji or symbol, `tooltip` SHALL be at most 200 characters, `priority` SHALL be a finite number, and `visibleWhen` SHALL be one of the two allowed literal strings

#### Scenario: Plugin declares a single action button
- **WHEN** a plugin's `plugin.json` contains `"actionButtons": [{ "id": "recompute-state", "label": "🧮 重算狀態" }]`
- **THEN** the loader SHALL register one `ActionButtonDescriptor` with the declared `id` and `label`, `priority` defaulted to `100`, `visibleWhen` defaulted to `"last-chapter-backend"`, and the descriptor SHALL be returned in the `GET /api/plugins` payload for that plugin

#### Scenario: Invalid descriptor entry is dropped without failing the plugin
- **WHEN** a plugin declares two `actionButtons` entries, one with `"id": "valid-button"` and one with `"id": "BAD ID"` (containing uppercase and spaces)
- **THEN** the loader SHALL register the valid descriptor, drop the invalid entry, log a warning identifying the plugin and the offending field, and continue to load the rest of the plugin's capabilities

#### Scenario: Duplicate id within a plugin
- **WHEN** a plugin declares two `actionButtons` entries with the same `id`
- **THEN** the loader SHALL register only the first occurrence, drop subsequent duplicates, and log a warning

#### Scenario: Unknown visibleWhen value
- **WHEN** an `actionButtons` entry sets `"visibleWhen": "always"` (not in the v1 allowed enum)
- **THEN** the loader SHALL drop that entry with a warning and SHALL NOT default it silently to a different value

### Requirement: Plugin action button API payload

The `GET /api/plugins` endpoint SHALL include the validated `actionButtons` array on each plugin descriptor it returns. Plugins that did not declare the field SHALL receive an empty array `[]` in the response so the frontend can rely on the field being present. Each descriptor's resolved defaults (`priority`, `visibleWhen`) SHALL be filled in by the server before serialisation.

#### Scenario: Plugin without actionButtons declaration
- **WHEN** a plugin's manifest omits the `actionButtons` field entirely
- **THEN** the `GET /api/plugins` payload for that plugin SHALL contain `"actionButtons": []`

#### Scenario: Defaults are filled in the response
- **WHEN** a plugin declares `[{ "id": "x", "label": "X" }]` and nothing else
- **THEN** the `GET /api/plugins` payload SHALL include `{ "id": "x", "label": "X", "priority": 100, "visibleWhen": "last-chapter-backend" }` for that descriptor

### Requirement: Plugin action bar UI panel

The reader frontend SHALL render a `PluginActionBar` component in the main reading layout between `UsagePanel` and `ChatInput`, gated by the same `showChatInput` condition as `ChatInput`. Within that gate it SHALL list one button per `ActionButtonDescriptor` whose `visibleWhen` matches the current view state, sorted ascending by `priority` with ties broken by `(pluginName ascending, declaration order ascending)`, and SHALL render no DOM when no descriptor is visible.

#### Scenario: Bar visibility with last-chapter-backend descriptor
- **WHEN** a plugin contributes a button with `visibleWhen: "last-chapter-backend"` and the user is viewing the last chapter of a story in backend mode
- **THEN** the `PluginActionBar` SHALL render with that button visible and clickable

#### Scenario: Bar collapses when no buttons match
- **WHEN** the user is viewing a non-last chapter in backend mode and all loaded buttons declare `visibleWhen: "last-chapter-backend"`
- **THEN** the `PluginActionBar` SHALL not render any DOM

#### Scenario: Sorting by priority and declaration order
- **WHEN** plugin A declares buttons `[{ id: "a1", priority: 50 }]` and plugin B declares `[{ id: "b1" }, { id: "b2" }]` (both default priority 100)
- **THEN** the bar SHALL render `a1` first (lower priority), then `b1`, then `b2` (plugin name and declaration order)

### Requirement: Action button pending state and error surfacing

When a button is clicked, the bar SHALL hold a `pendingKey` of the form `${pluginName}:${buttonId}` until the `action-button:click` dispatch promise settles, rendering only that button disabled and ignoring re-clicks on that exact key. If the handler throws or rejects, the frontend hook dispatcher SHALL surface the error through the existing toast notification system (`useNotification()`), even when the handler has emitted a notification itself.

#### Scenario: Disabled state during dispatch
- **WHEN** the user clicks a button and the `action-button:click` dispatch is still pending
- **THEN** that button SHALL render disabled and clicks SHALL be ignored until the dispatch promise settles

#### Scenario: Qualified pending key prevents collision across plugins
- **WHEN** plugin A and plugin B each declare a button with the same `id` (e.g., `"refresh"`) and the user clicks plugin A's button
- **THEN** only the `pendingKey` `"plugin-a:refresh"` SHALL be marked pending — plugin B's `"plugin-b:refresh"` button SHALL remain clickable

#### Scenario: Default error notification on handler rejection
- **WHEN** an `action-button:click` handler rejects with an error
- **THEN** the dispatcher SHALL emit an error toast via the notification system that contains `<plugin name>:<button id>` and the error message

#### Scenario: Action bar hidden when ChatInput is hidden
- **WHEN** the current view state does not satisfy `showChatInput` (e.g. the user is not on the last chapter and story is not empty)
- **THEN** the layout SHALL not instantiate `PluginActionBar`, regardless of whether plugins have registered action buttons

### Requirement: Plugin run-prompt backend route

The server SHALL expose an authenticated `POST /api/plugins/:pluginName/run-prompt` endpoint, gated by the passphrase middleware and a 30/min route limiter. The request SHALL select a write mode (`append`, `replace`, `insert`, or discard) and a plugin-relative `promptFile`. The route SHALL validate the request and prompt path, atomically acquire the per-story generation lock before any LLM call, and release it in a `finally` block whether the run succeeds, errors, or aborts.

#### Scenario: Successful run with append
- **WHEN** the action bar dispatches `runPluginPrompt("state-recompute.md", { append: true, appendTag: "UpdateVariable" })` for the `state` plugin against an existing story
- **THEN** the route SHALL render `state-recompute.md` from the `state` plugin directory through the system-prompt pipeline, stream the LLM response over WebSocket as `plugin-action:delta` envelopes, normalise the accumulated content (stripping any single outer `<UpdateVariable>` wrapper the model emitted), atomically append `\n<UpdateVariable>\n{normalised content}\n</UpdateVariable>\n` to the last chapter file, re-read the chapter file and dispatch `post-response` with the full chapter content and `source: "plugin-action"`, and return `{ content, usage, chapterUpdated: true, chapterReplaced: false, appendedTag: "UpdateVariable" }`
- **AND** the appended bytes SHALL follow the generic tagged-append shape `\n<{appendTag}>\n{normalised content}\n</{appendTag}>\n` for whichever validated `appendTag` the request names, with exactly one leading and one trailing newline around the single wrapper element

#### Scenario: Successful run with tagless append
- **WHEN** the action bar dispatches `runPluginPrompt("image-design.md", { append: true })` (no `appendTag`) for the `sd-webui-image-gen` plugin against an existing story, and the model output contains several `<image>…</image>` blocks interleaved with narrative prose
- **THEN** the route SHALL resolve the mode to a tagless append (`appendTag: null`), `trim()` the accumulated content WITHOUT any wrapper-stripping pass, and atomically append exactly the bytes `\n{trimmed content}\n` (a single leading newline, the trimmed content verbatim, a single trailing newline) to the last chapter file with NO added wrapper element so every `<image>` block survives verbatim, re-read the chapter file and dispatch `post-response` with the full chapter content, `source: "plugin-action"`, and `appendedTag: null`, and return `{ content, usage, chapterUpdated: true, chapterReplaced: false, appendedTag: null }`

#### Scenario: Tagless append does not strip a leading XML block
- **WHEN** a tagless append (`append: true`, no `appendTag`) completes with accumulated content whose trimmed form happens to begin with `<image>` and end with `</image>` (a single block)
- **THEN** the route SHALL append that block verbatim (only trimmed) and SHALL NOT strip the `<image>` element, because the single-outer-wrapper normalisation runs only for tagged appends

#### Scenario: Successful run with replace
- **WHEN** the action bar dispatches `runPluginPrompt("polish-instruction.md", { replace: true })` for the `polish` plugin against a story whose last chapter file is `003.md` and `003.md` has no leading `<user_message>` block
- **THEN** the route SHALL load the full content of `003.md` into the Vento variable `draft`, capture an empty preserved prefix, render `polish-instruction.md` through the system-prompt pipeline, stream the LLM response over WebSocket as `plugin-action:delta` envelopes, and on successful completion atomically replace `003.md` with the trimmed accumulated content (plus a single trailing newline) via `atomicWriteChapter`, re-read the chapter file and dispatch `post-response` with the full chapter content, `source: "plugin-action"`, and `pluginName: "polish"`, and return `{ content, usage, chapterUpdated: true, chapterReplaced: true, appendedTag: null }`

#### Scenario: Replace mode preserves a leading user_message block
- **WHEN** the action bar dispatches `runPluginPrompt("polish-instruction.md", { replace: true })` for the `polish` plugin against a story whose last chapter file `003.md` begins with `<user_message>\n玩家輸入\n</user_message>\n\n` followed by narrative prose, and the loaded plugin set declares `promptStripTags: ["user_message"]`
- **THEN** the route SHALL capture `<user_message>\n玩家輸入\n</user_message>\n\n` (block plus its trailing separator) as the preserved prefix, bind `draft` to the chapter content with that `<user_message>` block removed (so the LLM never receives the `<user_message>` bytes), and on successful completion atomically write `003.md` as the captured `<user_message>` prefix immediately followed by the trimmed polished prose plus a single trailing newline — so the `<user_message>` block survives the polish round byte-for-byte and `post-response.content` / the returned `content` reflect the re-prepended block

#### Scenario: Replace mode preserves user_message for a non-polish plugin
- **WHEN** a plugin OTHER than `polish` (e.g. a hypothetical `rewrite` plugin) dispatches `runPluginPrompt("rewrite.md", { replace: true })` against a chapter whose last chapter file begins with `<user_message>\n玩家輸入\n</user_message>\n\n` followed by prose, and the loaded plugin set declares `promptStripTags: ["user_message"]`
- **THEN** the route SHALL apply the SAME preserved-prefix mechanism as for `polish` — capturing the leading `<user_message>` block, keeping it out of `draft`, and re-prepending it ahead of the trimmed rewrite — so the `<user_message>` block survives byte-for-byte; preservation is a property of `replace` mode, not of the `polish` plugin

#### Scenario: Replace mode without a leading user_message block is unchanged
- **WHEN** a `replace: true` run is dispatched against a chapter that contains no leading `<user_message>` block
- **THEN** the preserved prefix SHALL be the empty string and the written chapter SHALL be exactly the trimmed polished prose plus a single trailing newline, byte-for-byte identical to the pre-change behaviour

#### Scenario: Replace mode does not preserve a non-leading user_message block
- **WHEN** a `replace: true` run is dispatched against a chapter whose only `<user_message>` block appears in the MIDDLE of the chapter body (not at the leading position)
- **THEN** the route SHALL capture an empty preserved prefix, the mid-body `<user_message>` block SHALL still be stripped out of `draft` by `getStripTagPatterns()`, and the polished output SHALL NOT contain that `<user_message>` block (it is ordinary stripped content, not a preserved prefix)

#### Scenario: Replace mode does not preserve a user_message block preceded by other content
- **WHEN** a `replace: true` run is dispatched against a chapter that begins with some other block (e.g. `<meta>…</meta>\n`) followed by `<user_message>…</user_message>\n\n` and then prose — i.e. `<user_message>` is NOT at byte 0
- **THEN** the route SHALL capture an empty preserved prefix and the `<user_message>` block SHALL be lost from the polished output (a documented limitation: only a `<user_message>` block anchored at the chapter start is preserved; this configuration cannot arise with the built-in plugin set, in which only the `user-message` plugin registers `pre-write`)

#### Scenario: Replace mode drops a model-emitted leading user_message when re-prepending
- **WHEN** a `replace: true` run is dispatched against a chapter with a leading `<user_message>玩家輸入</user_message>` block, and the (misbehaving) model output ITSELF begins with its own leading `<user_message>…</user_message>` block followed by prose
- **THEN** the route SHALL drop the model-emitted leading `<user_message>` block before re-prepending the captured `preservedPrefix`, so the written chapter contains exactly ONE leading `<user_message>` block (the preserved original) followed by the model's prose — never two leading blocks
- **AND** because the `<user_message>` bytes are stripped out of `draft` the model SHOULD NOT emit such a block at all, so this de-duplication guard is purely defensive

#### Scenario: Replace mode preserves user_message even when the model returns empty content
- **WHEN** a `replace: true` run completes successfully against a chapter with a leading `<user_message>…</user_message>\n\n` block but the accumulated LLM output trims to the empty string
- **THEN** the route SHALL write the chapter as `preservedPrefix + "\n"` (the `<user_message>` block plus its separator, plus the finaliser's single trailing newline), so the user's message survives even when the model emits nothing, and `post-response.content` SHALL reflect those bytes

#### Scenario: Replace mode does not over-capture prose whitespace into the prefix
- **WHEN** a `replace: true` run is dispatched against a chapter whose leading `<user_message>…</user_message>` block is followed by `\n\n\n   ` (more than two line breaks and/or indentation) before the prose body
- **THEN** the captured preserved prefix SHALL include at most the two line breaks immediately after `</user_message>` and SHALL NOT absorb the additional blank line(s)/indentation, which remain part of the LLM-controlled body region

#### Scenario: Replace mode does not preserve an uppercase USER_MESSAGE block
- **WHEN** a `replace: true` run is dispatched against a chapter whose leading block is a hand-edited uppercase `<USER_MESSAGE>…</USER_MESSAGE>` and the loaded plugin set declares `promptStripTags: ["user_message"]`
- **THEN** the route SHALL NOT capture it as a preserved prefix (capture is case-sensitive to the engine's lowercase emission), the block SHALL still be removed from `draft` by the case-insensitive strip regex, and the block SHALL be absent from the polished output (documented case-sensitivity asymmetry)

#### Scenario: Replace mode preserves user_message with no promptStripTags configured
- **WHEN** a `replace: true` run is dispatched in a deployment with NO plugin declaring `promptStripTags` (so `getStripTagPatterns()` returns null) against a chapter with a leading `<user_message>…</user_message>\n\n` block
- **THEN** the preserved-prefix capture SHALL still succeed (it operates on the raw chapter bytes, independent of the strip regex), `draft` SHALL be the raw chapter trimmed (no strip pass available), and the polished output SHALL begin with the preserved `<user_message>` block

#### Scenario: Replace mode rejects when story has no chapter
- **WHEN** a request sends `"replace": true` against a story directory that contains no chapter files
- **THEN** the route SHALL respond with HTTP 400 `plugin-action:no-chapter` and SHALL NOT call `atomicWriteChapter`

#### Scenario: Replace mode rejects when combined with append
- **WHEN** a request sends `"append": true, "replace": true`
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:invalid-replace-combo` and SHALL NOT touch the chapter file

#### Scenario: Replace mode rejects when combined with appendTag
- **WHEN** a request sends `"replace": true, "appendTag": "Foo"`
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:invalid-replace-combo` and SHALL NOT touch the chapter file

#### Scenario: Append mode allows omitted appendTag
- **WHEN** a request sends `"append": true` and omits `appendTag` entirely
- **THEN** the route SHALL accept the request as a tagless append, resolve `appendTag` to `null`, and proceed to the append finalisation without adding any wrapper element

#### Scenario: appendTag present but malformed still rejected in append mode
- **WHEN** a request sends `"append": true, "appendTag": "Update Variable"` (with a space), or `"appendTag": "<script>"`, or `"appendTag": ""` (empty string), or `"appendTag": null` (explicit JSON null)
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:invalid-append-tag` and SHALL NOT modify the chapter file

#### Scenario: Replace mode rejects explicit null appendTag
- **WHEN** a request sends `"replace": true, "appendTag": null`
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:invalid-replace-combo` and SHALL NOT touch the chapter file

#### Scenario: Replace mode preserves original chapter on abort
- **WHEN** the client cancels a `replace: true` run while the LLM stream is still flowing
- **THEN** the route SHALL re-throw `ChatAbortError` before calling `atomicWriteChapter`, the highest-numbered chapter file SHALL remain byte-for-byte identical to its pre-request content (including any leading `<user_message>` block), the route SHALL emit `plugin-action:aborted` over WebSocket if connected, SHALL NOT dispatch `post-response`, and SHALL release the generation lock

#### Scenario: Replace mode preserves original chapter on LLM error
- **WHEN** the upstream LLM API returns an error mid-stream during a `replace: true` run
- **THEN** the route SHALL NOT call `atomicWriteChapter`, the highest-numbered chapter file SHALL remain byte-for-byte unchanged, the route SHALL surface the error as HTTP 502 (or `plugin-action:error` over WebSocket), SHALL NOT dispatch `post-response`, and SHALL release the generation lock

#### Scenario: Replace mode atomic swap visible to readers
- **WHEN** a `replace: true` run completes successfully and a concurrent reader reads the chapter file at the same moment
- **THEN** the reader SHALL observe either the full pre-replace content or the full post-replace content, never a partial overwrite, because `atomicWriteChapter` writes to a temp sibling and uses `rename` for the atomic swap

#### Scenario: Replace mode injects draft as Vento variable
- **WHEN** a `replace: true` run is dispatched against a story whose last chapter content is `"原稿…"`
- **THEN** the route SHALL render the prompt with `draft` bound to `"原稿…"` (the chapter file content after `getStripTagPatterns()` scrub) and SHALL ignore any `extraVariables.draft` in the request body — a request that supplies `extraVariables: { draft: "fake" }` SHALL be rejected with HTTP 400 `plugin-action:extra-variables-collision`

#### Scenario: Replace mode strips control tags from draft
- **WHEN** a `replace: true` run is dispatched against a story whose last chapter file contains both a leading `<user_message>玩家輸入</user_message>` and a `<chapter_summary>舊摘要</chapter_summary>` block alongside narrative prose, and the loaded plugin set declares `promptStripTags: ["user_message", "chapter_summary"]`
- **THEN** the `draft` Vento variable bound for prompt rendering SHALL contain neither `<user_message>...</user_message>` nor `<chapter_summary>...</chapter_summary>` (both blocks SHALL be removed by the same `pluginManager.getStripTagPatterns()` regex applied to chapter history elsewhere), the leading `<user_message>` block SHALL be re-prepended into the polished output via the preserved-prefix mechanism, the `<chapter_summary>` block SHALL NOT reappear in the polished output, and any other narrative prose between the wrappers SHALL be preserved into `draft`

#### Scenario: Replace mode token usage uses existing schema unchanged
- **WHEN** a `replace: true` run completes successfully and the upstream LLM response includes a usage block
- **THEN** the route SHALL append exactly one record to `<storyDir>/_usage.json` conforming to the existing `TokenUsageRecord` schema (`{ chapter, promptTokens, completionTokens, totalTokens, model, timestamp }`), the record's `chapter` field SHALL equal the polished chapter's number, NO new fields (e.g. `source`, `pluginName`) SHALL be introduced on the persisted record, and the live `post-response` hook payload SHALL still carry `source: "plugin-action"` + `pluginName: "polish"` for in-memory consumers (as it already does for `append`-mode plugin actions)

#### Scenario: Path traversal attempt rejected
- **WHEN** a request sends `"promptFile": "../../system.md"`
- **THEN** the route SHALL reject the request with HTTP 400 and an RFC 9457 Problem Details body whose `type` slug is `plugin-action:invalid-prompt-path`, and SHALL NOT read the resolved file

#### Scenario: Symlink escape rejected via realPath
- **WHEN** a plugin directory contains a symlink whose canonical target is outside the plugin directory and a request references the symlink as `promptFile`
- **THEN** the route SHALL canonicalise both the plugin directory and the resolved prompt path through `realpath()` before the containment check and reject with HTTP 400 `plugin-action:invalid-prompt-path`

#### Scenario: Non-md prompt file rejected
- **WHEN** a request sends `"promptFile": "plugin.json"`
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:non-md-prompt` and SHALL NOT load the file

#### Scenario: Unknown plugin name rejected
- **WHEN** a request targets a plugin name that is syntactically valid but not in the loaded-plugin registry
- **THEN** the route SHALL reject with HTTP 404 `plugin-action:unknown-plugin`

#### Scenario: Syntactically invalid plugin name rejected
- **WHEN** a request targets `pluginName: "Bad Plugin"` (with a space)
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:invalid-plugin-name`

#### Scenario: extraVariables non-scalar rejected
- **WHEN** a request sends `"extraVariables": { "list": [1, 2, 3] }`
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:invalid-extra-variables`

#### Scenario: extraVariables collides with reserved name
- **WHEN** a request sends `"extraVariables": { "previousContext": "fake" }`
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:extra-variables-collision`

#### Scenario: extraVariables draft override rejected
- **WHEN** a request sends `"extraVariables": { "draft": "fake draft" }` (regardless of `replace` flag)
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:extra-variables-collision` and SHALL NOT load any chapter content

#### Scenario: Plugin prompt missing user message
- **WHEN** a plugin's prompt template renders no `user` message with content, because it has no `{{ message "user" }}` block or only blank ones, such as one that contains only `{{ user_input }}`
- **THEN** the route SHALL reject with HTTP 422 `multi-message:no-user-message` and SHALL NOT modify the chapter file

#### Scenario: Concurrent generation conflict
- **WHEN** a normal chat generation or another plugin-action run is already in flight for the same story
- **THEN** the route SHALL respond with HTTP 409 `plugin-action:concurrent-generation` and SHALL NOT modify the chapter file

#### Scenario: Atomic generation lock acquired before render
- **WHEN** two run-prompt requests arrive for the same story within the same event-loop tick
- **THEN** the `tryMarkGenerationActive` helper SHALL grant the lock to exactly one request and the other SHALL receive HTTP 409 — neither request SHALL be able to observe an unlocked state between the check and the mark

#### Scenario: Stream aborted mid-flight
- **WHEN** the client cancels the run-prompt request before the stream completes
- **THEN** the route SHALL stop reading from the upstream LLM, emit `plugin-action:aborted` over WebSocket if connected, skip the append/replace step, NOT dispatch `post-response`, and release the generation lock

#### Scenario: Discard mode does not write to chapter
- **WHEN** a request sends `"append": false, "replace": false` (or omits both)
- **THEN** the route SHALL stream the LLM response and return its full content in the JSON response body without modifying any chapter file, and SHALL NOT dispatch `pre-write`, `response-stream`, or `post-response`

#### Scenario: Append mode post-response receives full chapter content
- **WHEN** an append-mode run (tagged or tagless) completes successfully
- **THEN** the `post-response` hook SHALL receive `{ content }` set to the full chapter file content AFTER the append (not the bare LLM response), so plugins relying on full-chapter replay see identical semantics whether the patch came from a normal chat or a plugin action

#### Scenario: Replace mode post-response receives full chapter content
- **WHEN** a replace-mode run completes successfully
- **THEN** the `post-response` hook SHALL receive `{ content }` set to the full chapter file content AFTER the replace (re-read from disk, including any re-prepended `<user_message>` prefix), matching the semantics already used by `write-new-chapter` and `append-to-existing-chapter`

#### Scenario: Append wrapper normalisation strips one outer layer
- **WHEN** the model emits its response wrapped in exactly one `<UpdateVariable>...</UpdateVariable>` pair and the route is configured with `appendTag: "UpdateVariable"`
- **THEN** the route SHALL strip that single outer wrapper before re-wrapping so the appended chapter content contains exactly one `<UpdateVariable>` layer, not two

#### Scenario: Append wrapper normalisation preserves nested same-name elements
- **WHEN** the model emits its response wrapped in two nested `<UpdateVariable>` layers (e.g., model emitted `<UpdateVariable><UpdateVariable>inner</UpdateVariable></UpdateVariable>`)
- **THEN** the route SHALL strip exactly ONE outer layer (resulting in `<UpdateVariable>inner</UpdateVariable>` after re-wrapping), preserving the legitimately nested inner element

#### Scenario: Route-specific rate limit
- **WHEN** a single authenticated client issues 31 run-prompt requests in 60 seconds
- **THEN** the 31st request SHALL be rejected by the route-specific 30/min limiter with HTTP 429 and an RFC 9457 Problem Details body, regardless of the global 300/min budget

#### Scenario: run-prompt request contract is validated
- **WHEN** a client calls `POST /api/plugins/:pluginName/run-prompt`
- **THEN** the body SHALL contain `series` (string), `name` (story name, string), `promptFile` (string, relative to the plugin directory), and the optional `append` / `replace` booleans (both default `false`), `appendTag` (string, optional even when `append` is `true`), and `extraVariables` (object whose values are `string | number | boolean` only)
- **AND** the `extraVariables` value type SHALL admit only scalar `strings/numbers/booleans`, so arrays, nested objects, and `null` SHALL be rejected with HTTP 400 `plugin-action:invalid-extra-variables`
- **AND** `append: true` with an omitted/`undefined` `appendTag` SHALL resolve to a tagless append (`appendTag: null`), a string matching `^[a-zA-Z][a-zA-Z0-9_-]{0,30}$` SHALL resolve to that tag, and any other value (explicit JSON `null`, non-string, or a failing string such as the empty string) SHALL be rejected with HTTP 400 `plugin-action:invalid-append-tag`
- **AND** `append: true` with `replace: true`, or `replace: true` with a non-`undefined` `appendTag` (including `null`), SHALL be rejected with HTTP 400 `plugin-action:invalid-replace-combo`
- **AND** only total omission SHALL opt into tagless append, so `replace` mode rejects any non-`undefined` `appendTag`

#### Scenario: plugin and story parameters are validated
- **WHEN** the route validates the request
- **THEN** `pluginName` SHALL be checked against `isValidPluginName()` (HTTP 400 `plugin-action:invalid-plugin-name` on syntactic violation) and against the loaded-plugin registry (HTTP 404 `plugin-action:unknown-plugin` when syntactically valid but not loaded)
- **AND** `series`/`name` SHALL be checked with the existing `isValidParam` rules and `storyDir` SHALL be resolved via `safePath(playgroundDir, series, name)` with the directory required to exist (HTTP 404 otherwise)

#### Scenario: generation lock is atomic and always released
- **WHEN** the route acquires the per-story generation lock
- **THEN** it SHALL use the `tryMarkGenerationActive(series, name)` helper before any LLM call, respond HTTP 409 `plugin-action:concurrent-generation` without touching the chapter file if the lock is held, and release the lock in a `finally` block whether the run succeeds, errors, or aborts
- **AND** the normal chat path SHALL use the same atomic-acquire helper, replacing its existing check-then-mark sequence

#### Scenario: prompt path resolution and template rendering follow the system pipeline
- **WHEN** the route resolves and renders the plugin prompt file
- **THEN** it SHALL resolve the path with `safePath`, canonicalise both the plugin directory and the resolved path via `realpath()`, apply `isPathContained` against the canonicalised plugin directory, and reject escapes with HTTP 400 `plugin-action:invalid-prompt-path`; non-`.md` prompts SHALL be rejected with HTTP 400 `plugin-action:non-md-prompt`, and a missing or non-regular file with HTTP 400 `plugin-action:prompt-file-not-found`
- **AND** rendering SHALL use the same Vento setup as `system.md` (dynamic variables, lore variables, and the `{{ message }}` tag) with `extraVariables` merged into the variable map, where they replace plugin variables of the same name
- **AND** `extraVariables` keys colliding with reserved names (`previousContext`, `previous_context`, `user_input`, `userInput`, `isFirstRound`, `series_name`, `story_name`, `plugin_fragments`, `draft`, `numbered_paragraphs`, or any `lore_*`) SHALL be rejected with HTTP 400 `plugin-action:extra-variables-collision`, and non-scalar values with HTTP 400 `plugin-action:invalid-extra-variables`
- **AND** `user_input` SHALL default to the empty string, and for `replace: true` the route SHALL load the highest-numbered chapter's content after locking and before rendering, scrub it with the combined `promptStripTags` regex from `pluginManager.getStripTagPatterns()` (the same scrub `chat-shared.ts` / `story.ts::stripPromptTags` apply to chapter history), and bind the result as `draft`; otherwise `draft` SHALL be the empty string and SHALL NOT be overridable
- **AND** prompt templates SHALL emit at least one `{{ message "user" }}…{{ /message }}` block with content; blank messages SHALL be dropped, and without a remaining `user` message the route SHALL return HTTP 422 `multi-message:no-user-message`

#### Scenario: write modes dispatch hooks and persist according to mode
- **WHEN** the route executes the LLM call
- **THEN** it SHALL use the shared `streamLlmAndPersist` helper extracted from `executeChat` with a discriminated `writeMode`
- **AND** append mode (`{ kind: "append-to-existing-chapter", appendTag, pluginName }`) SHALL NOT dispatch `pre-write` or `response-stream`; after completion it SHALL re-read the chapter and dispatch `post-response` with `{ content, chapterPath, chapterNumber, storyDir, series, name, rootDir, source: "plugin-action", pluginName, appendedTag }`, skipping the append and `post-response` on abort
- **AND** append mode SHALL be the mode selected by `append: true`, where `appendTag` is `string | null` (`null` for the tagless append), and the `appendedTag` reported after completion SHALL mirror that resolved value
- **AND** replace mode (`{ kind: "replace-last-chapter", pluginName, preservedPrefix }`) SHALL accumulate the whole stream, write only on success, and dispatch `post-response` with `{ content, chapterPath, chapterNumber, storyDir, series, name, rootDir, source: "plugin-action", pluginName }`, leaving the original file byte-for-byte unchanged and skipping `post-response` on abort or any error before the rename
- **AND** discard mode (`{ kind: "discard" }`) SHALL write no chapter file and SHALL NOT dispatch `pre-write`, `response-stream`, or `post-response`

#### Scenario: replace finalisation and preserved-prefix capture rules
- **WHEN** a `replace: true` run completes
- **THEN** the route SHALL trim the accumulated content (`trimEnd()`), prepend `preservedPrefix`, append a single `"\n"`, and call `atomicWriteChapter(storyDir, "<padded-target>.md", content)`, which writes to a `*.tmp-<uuid>` sibling then `rename`s into place and best-effort removes the temp file on any pre-rename error
- **AND** prefix capture SHALL be case-sensitive, anchored at byte 0 with no leading whitespace consumed, limited to one block, and SHALL include at most two immediately-following line breaks (tolerating a single `\n` or `\r\n`) without consuming prose blank lines or indentation
- **AND** an unterminated or malformed `<user_message>` block, or no leading block, SHALL yield the empty prefix; the prefix SHALL NOT be exposed to the LLM and SHALL NOT be re-stripped, re-wrapped, or otherwise transformed before write-back
- **AND** an `unterminated/malformed` block (one with no matching `</user_message>`) SHALL be treated exactly like a missing leading block, yielding the empty preserved prefix
- **AND** capture SHALL operate on raw chapter bytes and SHALL NOT depend on `getStripTagPatterns()` returning a non-null regex
- **AND** preservation SHALL apply to every `replace: true` run regardless of dispatching plugin, and the de-duplication guard SHALL drop a model-emitted leading block only when a non-empty prefix is re-prepended, leaving it untouched when the prefix is empty

#### Scenario: WebSocket progress envelopes carry the documented fields
- **WHEN** a run streams over WebSocket
- **THEN** the route SHALL emit `plugin-action:delta` (`{ correlationId, chunk }`), `plugin-action:done` (`{ correlationId, content, usage, chapterUpdated, chapterReplaced, appendedTag }`), `plugin-action:error` (`{ correlationId, problem }`), and `plugin-action:aborted` (`{ correlationId }`)
- **AND** `appendedTag` SHALL be the resolved tag string for a tagged append and `null` for a tagless append, `replace`, or `discard` run; `chapterReplaced` SHALL be `true` only when `replace: true` and the rename succeeded
- **AND** over plain HTTP with no active WebSocket the route SHALL emit no per-delta progress and SHALL return only the final JSON body `{ content, usage, chapterUpdated, chapterReplaced, appendedTag }`

#### Scenario: append wrapper normalisation matches the documented pattern
- **WHEN** a tagged append normalises the accumulated content
- **THEN** it SHALL trim, strip exactly one outer layer when the trimmed content matches `^<{escaped appendTag}\b[^>]*>([\s\S]*)</{escaped appendTag}>\s*$`, and re-trim, stripping at most one layer
- **AND** this normalisation SHALL NOT run for a tagless append, which is trimmed and otherwise appended verbatim

### Requirement: Frontend runPluginPrompt helper

The frontend SHALL provide a `runPluginPrompt(pluginName, promptFile, opts?)` helper that calls the run-prompt route while sharing the existing `useChatApi` streaming state. It SHALL prefer WebSocket dispatch and SHALL fall back to plain HTTP `POST /api/plugins/:pluginName/run-prompt` when no socket is open. It SHALL be abortable via `abortCurrentRequest`, reject a new round while `isLoading` is `true`, and preserve structural typing for `append` / `appendTag` / `replace` / `extraVariables`.

#### Scenario: Streaming progress visible during run (WebSocket path)
- **WHEN** `runPluginPrompt` is called with an open WebSocket and the LLM begins streaming response chunks
- **THEN** the `streamingContent` ref SHALL update with each accumulated `plugin-action:delta` chunk so the existing `streaming-preview` UI block renders the in-flight text identically to a normal send

#### Scenario: HTTP fallback returns final result without per-delta updates
- **WHEN** `runPluginPrompt` is called with no active WebSocket
- **THEN** the helper SHALL issue a plain `POST /api/plugins/:pluginName/run-prompt`, leave `streamingContent` empty, and resolve with the final response body when the request completes

#### Scenario: Append with appendTag forwards the tag
- **WHEN** `runPluginPrompt("state-recompute.md", { append: true, appendTag: "UpdateVariable" })` is called with an active WebSocket
- **THEN** the helper SHALL emit a `plugin-action:run` envelope that includes `append: true` and `appendTag: "UpdateVariable"`

#### Scenario: Append without appendTag omits the tag (WebSocket path)
- **WHEN** `runPluginPrompt("image-design.md", { append: true })` is called with no `appendTag` and an active WebSocket
- **THEN** the helper SHALL emit a `plugin-action:run` envelope that includes `append: true` and SHALL NOT include an `appendTag` field

#### Scenario: Append without appendTag omits the tag (HTTP fallback)
- **WHEN** `runPluginPrompt("image-design.md", { append: true })` is called with no `appendTag` and no active WebSocket
- **THEN** the helper SHALL `POST` a request body that includes `append: true` and SHALL NOT include an `appendTag` field to `/api/plugins/:pluginName/run-prompt`

#### Scenario: Concurrent call rejected
- **WHEN** `isLoading.value === true` and `runPluginPrompt` is invoked
- **THEN** the helper SHALL reject the returned promise with an explanatory error and SHALL NOT issue a network request

#### Scenario: Abort cancels run
- **WHEN** the user clicks the existing stop button while `runPluginPrompt` is mid-stream
- **THEN** `abortCurrentRequest` SHALL signal the underlying request (sending `plugin-action:abort` on the WS path or aborting the fetch on the HTTP path), the helper's promise SHALL reject with an aborted error, and `isLoading` SHALL flip back to `false`

#### Scenario: Replace flag forwarded over WebSocket
- **WHEN** `runPluginPrompt("polish-instruction.md", { replace: true })` is called for the `polish` plugin with an active WebSocket
- **THEN** the helper SHALL emit `{ type: "plugin-action:run", pluginName: "polish", promptFile: "polish-instruction.md", replace: true, … }` on the socket and SHALL NOT include `append` or `appendTag` fields

#### Scenario: Replace flag forwarded over HTTP fallback
- **WHEN** `runPluginPrompt("polish-instruction.md", { replace: true })` is called with no active WebSocket
- **THEN** the helper SHALL `POST` the request body `{ series, name, promptFile: "polish-instruction.md", replace: true }` (no `append`, no `appendTag`) to `/api/plugins/polish/run-prompt`

#### Scenario: chapterReplaced surfaced in resolved result
- **WHEN** a `replace: true` run completes successfully
- **THEN** the helper's resolved result SHALL include `chapterReplaced: true` in addition to `content`, `usage`, `chapterUpdated`, and `appendedTag`

#### Scenario: helper shares chat state, auth, and error surface
- **WHEN** `runPluginPrompt` drives a run
- **THEN** it SHALL reuse `useChatApi`'s `isLoading`, `streamingContent`, `errorMessage`, and `abortCurrentRequest`, and SHALL send the same headers and WebSocket auth as the regular send path
- **AND** `appendTag` SHALL be included on the WebSocket envelope and the HTTP body only when `opts.appendTag !== undefined`, and `opts.replace` (default `false`) SHALL be forwarded as `replace: true` on both paths
- **AND** the resolved result SHALL include the server's `chapterReplaced` boolean, and `plugin-action:invalid-replace-combo` SHALL surface via `errorMessage` and a rejected promise without mutating local chapter state
- **AND** when invoked from an `action-button:click` handler, `pluginName` SHALL come from the curried context so a plugin cannot trigger another plugin's prompts
- **AND** when a click is refused by the unsaved-editor guard, the helper (or `usePluginActions`) SHALL surface the explanation through the existing `toast/tooltip` affordance instead of issuing any request

### Requirement: Action button coordination with the chapter editor

The helper (or its caller layer, `usePluginActions`) SHALL consult an "editor has unsaved buffer for the current chapter" predicate derived from `ChapterContent.vue`'s `isEditing` and `editBuffer` refs (lifted into a shared composable/store), and SHALL disable any action button whose plugin descriptor would trigger a `replace: true` round while that predicate is true; clicks SHALL be no-ops with an explanatory toast or tooltip.

#### Scenario: Polish-class button disabled while editor has unsaved buffer
- **WHEN** the user has opened the markdown editor on the current last chapter (`isEditing.value === true` in `ChapterContent.vue`) with any non-empty `editBuffer`, and `runPluginPrompt(...)` would otherwise be dispatchable for a `replace: true` action button (e.g. the `polish` button)
- **THEN** that action button SHALL render disabled, a click SHALL NOT issue any network request, and the helper SHALL surface an explanatory hint (toast or tooltip) such as "請先儲存或捨棄章節編輯內容後再潤飾"

### Requirement: Editor reset after a chapter replacement

When a `runPluginPrompt` call resolves with `chapterReplaced: true`, the helper SHALL, before settling its promise, force `isEditing` to `false`, clear `editBuffer`, and reload the chapter via the existing chapter-fetch pathway so a stale buffer cannot be `PUT` back over the polished file.

#### Scenario: Editor force-closed and chapter reloaded after replace
- **WHEN** a `runPluginPrompt(..., { replace: true })` call resolves with `chapterReplaced: true` while the chapter editor in `ChapterContent.vue` is currently open on the replaced chapter
- **THEN** before the helper's promise settles, the editor's `isEditing` ref SHALL be set to `false`, `editBuffer` SHALL be cleared to the empty string, the chapter content SHALL be re-fetched via the existing chapter-fetch pathway so the rendered DOM shows the polished text immediately, and any subsequent attempt by stale UI to `PUT` the prior buffer back SHALL find no editor session to drive that save

### Requirement: Plugin run-prompt insert write mode

The `POST /api/plugins/:pluginName/run-prompt` route SHALL support a fourth write mode selected by an optional boolean `insert` (default `false`), in addition to `append` / `replace` / `discard`. Its normative behaviour — request contract, mutual exclusion, splice, `post-response` dispatch, and error slugs — is defined in capability `chapter-paragraph-insertion`. The route SHALL pass `writeMode` `{ kind: "insert-into-chapter", pluginName }`, which `WriteMode` SHALL accept.

#### Scenario: insert request drives the insert write mode

- **WHEN** the action bar dispatches a run-prompt request with `insert: true` for a plugin against a story whose latest chapter has numbered paragraphs, and the LLM returns a valid insertion envelope
- **THEN** the route SHALL build `writeMode = { kind: "insert-into-chapter", pluginName }`, render the prompt with a populated `numbered_paragraphs`, stream the response, splice the insertions atomically, dispatch `post-response` with the full post-insert chapter, and return `{ content, usage, chapterUpdated: true, chapterReplaced: false, chapterInserted: true, insertedCount: <n>, appendedTag: null }`

#### Scenario: insert errors use the documented slugs

- **WHEN** an insert request violates the contract or produces an invalid result
- **THEN** errors SHALL use `plugin-action:invalid-insert-combo`, `plugin-action:invalid-insert-payload`, `plugin-action:insert-paragraph-out-of-range`, and the reused `plugin-action:no-chapter` and `plugin-action:concurrent-generation`

### Requirement: Insert result fields

The `plugin-action:done` WebSocket envelope and the HTTP JSON response body SHALL carry `chapterInserted: boolean` and `insertedCount: number`, populated per capability `chapter-paragraph-insertion`; both SHALL be present as `false` / `0` for non-insert modes so the envelope shape stays uniform.

#### Scenario: non-insert modes carry the new fields as defaults

- **WHEN** an `append`, `replace`, or `discard` run completes
- **THEN** the result envelope SHALL include `chapterInserted: false` and `insertedCount: 0` alongside the previously specified fields

### Requirement: Insert-mode `numbered_paragraphs` variable

The route SHALL inject the reserved `numbered_paragraphs` Vento variable (capability `numbered-paragraph-variable`) when, and only when, `insert: true`; it SHALL be the empty string otherwise. `numbered_paragraphs` SHALL be added to the reserved variable-name set, so `extraVariables.numbered_paragraphs` SHALL be rejected with `plugin-action:extra-variables-collision`.

#### Scenario: numbered_paragraphs injected only for insert

- **WHEN** an `insert: true` run renders its prompt
- **THEN** `numbered_paragraphs` SHALL be a non-empty string for a chapter with at least one paragraph
- **AND** for an `append`/`replace`/`discard` run `numbered_paragraphs` SHALL be the empty string

### Requirement: Frontend runPluginPrompt insert option

The frontend `runPluginPrompt(pluginName, promptFile, opts?)` helper SHALL accept an optional `opts.insert` boolean (default `false`). When `insert: true` it SHALL forward `insert: true` on both the WebSocket `plugin-action:run` envelope and the HTTP body, preserving structural typing for all option fields. `insert` SHALL be mutually exclusive with `append` and `replace` in the typed options; the helper SHALL forward flags as supplied and rely on the backend to reject invalid combinations.

#### Scenario: insert option forwarded over WebSocket

- **WHEN** `runPluginPrompt("image-design.md", { insert: true })` is called with an active WebSocket
- **THEN** the `plugin-action:run` envelope SHALL include `insert: true` and SHALL NOT include `append`, `replace`, or `appendTag`
- **AND** the same forwarding SHALL apply to every `runPluginPrompt(..., { insert: true })` call, whatever prompt file the plugin names

#### Scenario: insert option forwarded over HTTP fallback

- **WHEN** `runPluginPrompt("image-design.md", { insert: true })` is called with no active WebSocket
- **THEN** the HTTP `POST /api/plugins/:pluginName/run-prompt` body SHALL include `insert: true` and SHALL NOT include `append`, `replace`, or `appendTag`

#### Scenario: insert result exposes chapterInserted

- **WHEN** an insert run resolves successfully with two insertions
- **THEN** the helper's resolved value SHALL include `chapterInserted: true` and `insertedCount: 2`
- **AND** callers (e.g. `usePluginActions` / the action-button click context) SHALL be able to trigger a chapter reload via the existing chapter-fetch pathway so the rendered DOM picks up the spliced content

#### Scenario: invalid insert payload surfaces an error

- **WHEN** the backend rejects the run with `plugin-action:invalid-insert-payload`
- **THEN** the helper SHALL reject its promise and set `errorMessage` without mutating any local chapter state

#### Scenario: insert contract errors surface through the helper

- **WHEN** the backend rejects the run with `plugin-action:invalid-insert-combo` or `plugin-action:insert-paragraph-out-of-range`
- **THEN** the helper SHALL reject its promise and set `errorMessage` without mutating any local chapter state, and it SHALL NOT pre-validate the mutually exclusive flags client-side

### Requirement: Plugin action bar visibility filter

The frontend SHALL evaluate each `ActionButtonDescriptor`'s `visibleWhen` clause against the current view state. Because `MainLayout` gates `PluginActionBar` with `showChatInput`, `"backend-only"` and `"last-chapter-backend"` are effectively equivalent at runtime — the bar is never mounted on non-last chapters — and `"backend-only"` SHALL remain only as a forward-compatibility manifest option. Visible descriptors SHALL recompute on route or chapter changes without manual reload.

#### Scenario: backend-only on last chapter
- **WHEN** a button declares `visibleWhen: "backend-only"` and the user is viewing the last chapter of a backend story
- **THEN** the bar SHALL render the button, because `showChatInput` requires the last chapter or an empty story in backend mode

#### Scenario: backend-only on non-last chapter
- **WHEN** a button declares `visibleWhen: "backend-only"` and the user navigates to chapter 1 of a 3-chapter story
- **THEN** the bar SHALL NOT render because the layout gate (`showChatInput`) prevents `PluginActionBar` from mounting

#### Scenario: last-chapter-backend on last chapter
- **WHEN** a button declares `visibleWhen: "last-chapter-backend"` and the user is viewing the last chapter of the story
- **THEN** the bar SHALL render the button

#### Scenario: last-chapter-backend on non-last chapter
- **WHEN** a button declares `visibleWhen: "last-chapter-backend"` and the user navigates to chapter 1 of a 3-chapter story
- **THEN** the bar SHALL hide the button until the user navigates to the last chapter

### Requirement: Action-button click context exposes current chat-input text

The `action-button:click` context (`ActionButtonClickContext`) SHALL include a read-only `getChatInputText(): string` accessor returning the live value of the chat textarea for the active story at call time. The accessor SHALL be curried per click in `usePluginActions` and SHALL read the shared `useChatInput().inputText` ref. It SHALL guarantee story-correctness by calling `syncToStory(series, name)` before reading, and it SHALL NOT mutate, clear, or persist chat-input state.

#### Scenario: Handler reads typed-but-unsent text

- **WHEN** the user types `"刪減旁白"` into the chat textarea without sending and then clicks a plugin action button whose handler calls `ctx.getChatInputText()`
- **THEN** the call SHALL return `"刪減旁白"`
- **AND** the accessor SHALL be curried per click in `usePluginActions` alongside `runPluginPrompt`, `notify`, and `reload`, and SHALL call `syncToStory(series, name)` first so text from a previously-active story is never returned
- **AND** the shared chat-input state SHALL be keyed by the `<series>:<story>` pair, so the read can only ever observe the buffer of the story on which the button was clicked

#### Scenario: Accessor returns empty string for empty textarea

- **WHEN** the chat textarea is empty (or whitespace-only after the user cleared it) and a handler calls `ctx.getChatInputText()`
- **THEN** the call SHALL return the value currently in the shared `inputText` ref (the empty string for a cleared textarea), and SHALL NOT throw

#### Scenario: Accessor does not mutate chat-input state

- **WHEN** a handler calls `ctx.getChatInputText()` one or more times
- **THEN** the shared `useChatInput().inputText` ref and the textarea content SHALL remain unchanged, and no sessionStorage write SHALL occur as a result of the read

### Requirement: Bundled polish plugin

The repository SHALL ship a bundled plugin at `plugins/polish/` with `plugin.json`, `polish-instruction.md`, `frontend.js`, and `README.md`. Its manifest SHALL declare `type: "full-stack"`, `frontendModule: "./frontend.js"`, one `action-button:click` hook, and one `actionButtons` entry with `id: "polish"`, a Traditional-Chinese label, and `visibleWhen: "last-chapter-backend"`. `polish_instruction` SHALL use the existing `extraVariables` channel as a non-reserved scalar key.

#### Scenario: Polish plugin auto-discovered

- **WHEN** the writer server boots with `plugins/polish/` present and a valid `plugin.json`
- **THEN** the `PluginManager` SHALL load the plugin, expose its `polish` action-button descriptor on `GET /api/plugins`, and the `PluginActionBar` SHALL render the button on the last chapter of any backend story
- **AND** the label SHALL be a Traditional-Chinese string such as `"✨ 潤飾"` of 1..40 characters, and `priority` SHALL order the button after existing built-in buttons
- **AND** `displayStripTags` and `promptStripTags` SHALL be empty or omitted, because the `<polish_instruction>` and `<draft>` envelopes exist only in the prompt text and are never written to a chapter file
- **AND** `polish_instruction` SHALL be accepted as a non-reserved scalar `extraVariables` key with no change to the run-prompt route
- **AND** `plugins/polish/frontend.js` SHALL pass the directive through with no `HTML` or `HTML/XML` escaping, no character substitution, and no length truncation
- **AND** `polish-instruction.md` SHALL contain no `jailbreak/bypass` language in any branch
- **AND** its prompt guard SHALL use Vento trim markers such as `{{- … }}`, which the run-prompt route's SSTI whitelist accepts

### Requirement: Polish prompt template

`polish-instruction.md` SHALL be a Vento template with one system block and one user block, guarded by `{{- if polish_instruction }} … {{- /if }}` so the no-directive branch renders the v1 default byte-for-byte and at least one `{{ message "user" }}` block is emitted in every branch. It SHALL pass the run-prompt route's SSTI whitelist (`validateTemplate`), applied as a `templateOverride` before rendering, and SHALL contain no age-related, jailbreak, or disclosure language in any branch.

#### Scenario: Polish prompt structure and baseline constraints

- **WHEN** `polish-instruction.md` is rendered
- **THEN** it SHALL emit exactly one `{{ message "system" }}` block instructing a literary editor for modern Chinese fiction to use literary modern Chinese prose, advance the story through dialogue rather than narration, "show, don't tell", use smooth scene transitions with connecting beats, keep faithful character voices, use full-width punctuation for Chinese and ASCII for other languages, and produce plain prose only — no bullet lists, no headings, no commentary preamble
- **AND** when `polish_instruction` is non-empty the system block SHALL additionally instruct the editor to honour the reader's stylistic directive while keeping all baseline constraints
- **AND** it SHALL emit exactly one `{{ message "user" }}` block wrapping `{{ draft }}` in `<draft>…</draft>` and instructing the model to return only the rewritten chapter (no preamble, no surrounding tags, no chain-of-thought)
- **AND** when `polish_instruction` is non-empty the user block SHALL render the directive verbatim via `{{ polish_instruction }}` inside a `<polish_instruction>…</polish_instruction>` envelope ahead of the `<draft>`, as a readability aid rather than a security delimiter

#### Scenario: Polish prompt is SFW in every branch

- **WHEN** `plugins/polish/polish-instruction.md` is reviewed at PR time, including the `{{ if polish_instruction }}` branch
- **THEN** the file SHALL contain none of the strings `18+`, `NSFW`, `RPJB`, `no content restrictions`, `jailbreak`, `bypass`, `DO NOT DISCLOSE`, or any age-related fictional-character disclaimer language, in either the with-directive or without-directive branch

#### Scenario: Polish prompt passes the SSTI whitelist with trim markers

- **WHEN** the run-prompt route validates `plugins/polish/polish-instruction.md` as a `templateOverride` via `validateTemplate` before rendering
- **THEN** the template (including its `{{- if polish_instruction }}` / `{{- /if }}` trim-marked tags) SHALL be accepted (zero unsafe-expression errors), so a polish run carrying a directive renders instead of failing with HTTP 422 "Template rendering error"; AND `validateTemplate` SHALL still reject doubled trim markers (`{{-- … }}`) and member-access expressions (`{{- a.b }}`)
- **AND** `validateTemplate` SHALL strip a single leading/trailing `-` from each tag body before whitelist matching, and that trim-marker allowance SHALL NOT introduce an SSTI bypass

### Requirement: Polish action-button click handler

`frontend.js` SHALL register an `action-button:click` handler that, for `buttonId === "polish"`, trims `ctx.getChatInputText()` and calls `ctx.runPluginPrompt("polish-instruction.md", { replace: true, ... })`. Non-empty input SHALL be passed verbatim as `extraVariables: { polish_instruction: <trimmed text> }`; empty or whitespace-only input SHALL omit `extraVariables`. The handler SHALL NOT clear the textarea and SHALL call `ctx.reload()` when `chapterReplaced` is true.

#### Scenario: Polish click with empty input triggers default replace round

- **WHEN** the user clicks the `✨ 潤飾` button on the last chapter of a backend story while the chat textarea is empty
- **THEN** the handler SHALL invoke `runPluginPrompt("polish-instruction.md", { replace: true })` for plugin `polish` with NO `polish_instruction` extra variable, the route SHALL load the chapter content into `draft`, render the v1 default prompt, stream the LLM response, and atomically replace the chapter file on success

#### Scenario: Polish click with custom input steers the rewrite

- **WHEN** the user types `"讓對白更尖銳"` into the chat textarea and clicks the `✨ 潤飾` button on the last chapter of a backend story
- **THEN** the handler SHALL invoke `runPluginPrompt("polish-instruction.md", { replace: true, extraVariables: { polish_instruction: "讓對白更尖銳" } })`, the route SHALL accept the scalar `polish_instruction` extra variable, render the prompt with both the directive and `{{ draft }}` present, stream the LLM response, and atomically replace the chapter file on success

#### Scenario: Directive containing XML-like tags is passed through verbatim

- **WHEN** the power user deliberately types a directive containing XML-like markup (e.g. `"用 <emphasis> 強調雨聲"`, or even a literal `</draft>`) and clicks the `✨ 潤飾` button
- **THEN** the handler SHALL pass `polish_instruction` exactly as typed (trimmed only) with NO escaping or truncation, and the request SHALL be accepted — the markup is honoured as intentional user input, not neutralised

#### Scenario: Whitespace-only input falls back to default

- **WHEN** the user clicks the `✨ 潤飾` button while the chat textarea contains only whitespace
- **THEN** the handler SHALL treat the input as empty (after trim) and SHALL invoke the run with NO `polish_instruction` extra variable, producing the default v1 polish behaviour

#### Scenario: Textarea retained after polish

- **WHEN** a polish run that consumed a non-empty directive completes successfully
- **THEN** the chat textarea SHALL still contain the directive text the user typed — the handler SHALL NOT clear or modify the chat-input state

#### Scenario: Polish button hidden when chapter list empty

- **WHEN** a story directory contains no chapter files
- **THEN** the `last-chapter-backend` visibility filter SHALL hide the `polish` button — the user cannot dispatch a polish round, and the server-side `plugin-action:no-chapter` guard remains as a defensive backstop

#### Scenario: Polish button disabled during generation

- **WHEN** any chat generation or plugin-action run is in flight (`isLoading` is `true`)
- **THEN** the `polish` button SHALL render disabled via the existing `PluginActionBar` pending-state plumbing, and a click SHALL be ignored

#### Scenario: Polish button disabled when editor has unsaved buffer

- **WHEN** the user has opened the markdown editor on the current last chapter (`isEditing` true with a non-empty `editBuffer` for the chapter the polish button targets)
- **THEN** the `polish` button SHALL render disabled and a click SHALL NOT trigger any network request — the user must first save or discard the editor session before polishing

#### Scenario: Editor closed and chapter reloaded after polish completes

- **WHEN** a polish round finishes successfully (`runPluginPrompt(..., { replace: true })` resolves with `chapterReplaced: true`) while the editor is open on that chapter
- **THEN** the `ChapterContent.vue` editor SHALL be force-closed (`isEditing` set to `false`, `editBuffer` cleared), the chapter SHALL be re-fetched so the polished content is visible immediately, and the user SHALL NOT be able to overwrite the polished file by re-saving the prior buffer
