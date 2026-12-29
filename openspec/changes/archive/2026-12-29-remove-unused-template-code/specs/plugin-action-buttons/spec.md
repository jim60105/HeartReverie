# plugin-action-buttons

## MODIFIED Requirements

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
