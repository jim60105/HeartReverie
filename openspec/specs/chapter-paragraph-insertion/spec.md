# chapter-paragraph-insertion Specification

## Purpose

Defines the `insert` write mode of the plugin run-prompt route: a paragraph-addressed, atomic mechanism that splices LLM-produced content into the highest-numbered chapter of a story. The mode parses a JSON insertion envelope (optionally produced by an `insert-transform` backend hook from a plugin-specific response shape), resolves each insertion against the canonical chapter paragraph segmentation (capability `numbered-paragraph-variable`), and applies the splice atomically under the per-story generation lock.

## Requirements

### Requirement: Insert write mode request contract

The `POST /api/plugins/:pluginName/run-prompt` route SHALL accept an optional boolean `insert` field (default `false`) that splices the LLM result by paragraph into the highest-numbered chapter of `storyDir` (capability `numbered-paragraph-variable`). `insert` SHALL be mutually exclusive with `append`, `replace`, and `appendTag`; violations SHALL be HTTP 400 `plugin-action:invalid-insert-combo` without file writes, and a chapterless story SHALL be HTTP 400 `plugin-action:no-chapter`.

#### Scenario: insert flag selects the insert write mode

- **WHEN** a request sends `"insert": true` against a story whose highest-numbered chapter file exists
- **THEN** the route SHALL render the prompt, stream the LLM response, parse it as a JSON insertion envelope, and atomically splice the insertions into that chapter file
- **AND** the route SHALL NOT append to or replace the chapter as a whole

#### Scenario: insert combined with append is rejected

- **WHEN** a request sends `insert: true` together with `append: true`
- **THEN** the route SHALL reject with HTTP 400 and a `type` slug of `plugin-action:invalid-insert-combo`, and SHALL NOT touch the chapter file

#### Scenario: insert combined with replace is rejected

- **WHEN** a request sends `insert: true` together with `replace: true`
- **THEN** the route SHALL reject with HTTP 400 and a `type` slug of `plugin-action:invalid-insert-combo`, and SHALL NOT touch the chapter file

#### Scenario: insert combined with appendTag is rejected

- **WHEN** a request sends `"insert": true, "appendTag": "image"`, or `"insert": true` with an explicit JSON `null` `appendTag`
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:invalid-insert-combo` and SHALL NOT touch the chapter file
- **AND** any non-`undefined` `appendTag` SHALL count as set, including an explicit JSON `null`

#### Scenario: insert against a chapterless story is rejected

- **WHEN** a request sends `"insert": true` against a story directory that contains no chapter files
- **THEN** the route SHALL respond with HTTP 400 `plugin-action:no-chapter` and SHALL NOT write any file

#### Scenario: absent write-mode flags behave as discard

- **WHEN** a request sends none of `insert`, `append`, or `replace`, or sends all three as `false`
- **THEN** the route SHALL behave as the existing `discard` mode

### Requirement: Insert-transform hook

Inside the per-story generation lock and before envelope parsing, the engine SHALL dispatch a backend hook stage `insert-transform` whose context carries `correlationId`, `pluginName`, the unnormalised accumulated `rawResponse`, the rendered `numberedParagraphs`, `series`, `name`, `storyDir`, and a mutable `envelope` slot initialised to `null`. After dispatch the engine SHALL use `context.envelope` as the canonical envelope when it is a non-empty string, else fall back to `rawResponse`.

#### Scenario: transform hook produces the canonical envelope from a plugin-specific response

- **WHEN** a plugin registers an `insert-transform` handler and the LLM returns the plugin's own flat schema (e.g. an array of `{ insertAfterParagraph, imgthink, title, prompt, negativePrompt, nlPrompt }` objects)
- **THEN** the engine SHALL dispatch `insert-transform` with `rawResponse` set to that response and `pluginName` set to the calling plugin
- **AND** the handler SHALL assemble `{ "insertions": [ { "insertAfterParagraph", "text" } … ] }` and set `context.envelope` to its JSON string
- **AND** the engine SHALL parse `context.envelope` (not `rawResponse`) and splice the resulting insertions

#### Scenario: no transform handler falls back to the raw response

- **WHEN** no `insert-transform` handler sets `context.envelope`
- **THEN** the engine SHALL parse the raw accumulated response directly as the canonical insertion envelope
- **AND** `rawResponse` SHALL be the full accumulated LLM response string, NOT normalised — exactly as `streamed/accumulated`

#### Scenario: transform hook runs under the lock before any write

- **WHEN** an insert run dispatches `insert-transform`
- **THEN** the dispatch SHALL occur inside the per-story generation lock and BEFORE `atomicWriteChapter`
- **AND** a handler that fails to set a valid `envelope` (whether it throws — caught/logged by the dispatcher — or simply leaves `envelope` unset) SHALL result in the raw response being parsed, which fails before any write, leaving the chapter byte-for-byte unchanged and dispatching no `post-response`
- **AND** a domain-specific response shape that does not match an envelope SHALL fail `normalisation/validation` and surface `plugin-action:invalid-insert-payload`
- **AND** NOTE: serial backend-hook handler exceptions are caught and logged by the dispatcher (they do NOT propagate), so a handler signals failure by leaving `envelope` unset rather than relying on `throw`

### Requirement: Insert-transform stage is serial and origin-filtered

`insert-transform` SHALL be a SERIAL, mutating backend stage: it SHALL NOT be added to the parallel allowlist and its context SHALL NOT be deep-frozen, so a handler can write `envelope`. Handlers SHALL act only when `context.pluginName` equals their own plugin name. The engine SHALL NOT inspect the domain-specific shape a handler consumed, and dispatcher-caught handler exceptions SHALL NOT propagate, so a handler signals failure by leaving `envelope` unset.

#### Scenario: transform handler is origin-filtered

- **WHEN** an `insert-transform` handler owned by plugin A receives a context whose `pluginName` is plugin B
- **THEN** the handler SHALL NOT modify `context.envelope` (it acts only on its own plugin's runs)

#### Scenario: handler exception is caught and does not abort the run

- **WHEN** an `insert-transform` handler throws
- **THEN** the dispatcher SHALL catch and log the exception without propagating it
- **AND** the engine SHALL proceed to parse `rawResponse`, whose failure leaves the chapter unchanged

### Requirement: JSON insertion envelope contract

In insert mode the engine SHALL parse the canonical envelope string (`insert-transform` output when set, otherwise the accumulated response) as one JSON insertion envelope after trimming and stripping at most one Markdown fence. It MUST be an object with an `insertions` array of `{ insertAfterParagraph, text }` objects — a safe non-negative integer and a non-empty opaque string. Failures SHALL respond HTTP 422 `plugin-action:invalid-insert-payload` with the chapter unchanged.

#### Scenario: well-formed envelope is parsed

- **WHEN** the accumulated response is `{"insertions":[{"insertAfterParagraph":2,"text":"<imgthink>…</imgthink>\n<image>【A】### prompt ### negativePrompt ### nlPrompt ###</image>"}]}`
- **THEN** the engine SHALL parse one insertion targeting paragraph 2 and SHALL splice its `text` after paragraph 2

#### Scenario: response wrapped in a json code fence is accepted

- **WHEN** the accumulated response is a ` ```json ` … ` ``` ` fenced block whose body is a valid insertion envelope
- **THEN** the engine SHALL strip the single outer fence (the accepted `json …` form) and parse the inner JSON successfully

#### Scenario: non-JSON response is rejected

- **WHEN** `normalisation/parsing` of the canonical envelope fails because the accumulated response is prose such as `對不起，我無法完成此任務。`
- **THEN** the route SHALL respond HTTP 422 and a `type` slug of `plugin-action:invalid-insert-payload`, and SHALL NOT modify the chapter file
- **AND** the engine SHALL NOT perform heuristic scavenging (e.g. extracting the first `{...}`) beyond the single-fence strip

#### Scenario: malformed entry is rejected

- **WHEN** the envelope parses but an element is `{"insertAfterParagraph":"two","text":"x"}` (non-integer index)
- **THEN** the route SHALL respond HTTP 422 `plugin-action:invalid-insert-payload` and SHALL NOT modify the chapter file

#### Scenario: empty text is rejected

- **WHEN** an element is `{"insertAfterParagraph":1,"text":""}`
- **THEN** the route SHALL respond HTTP 422 `plugin-action:invalid-insert-payload` and SHALL NOT modify the chapter file

### Requirement: Empty insertion envelope is a no-op

An empty `insertions` array (`[]`) SHALL be accepted as a no-op: the route SHALL write nothing, SHALL NOT dispatch `post-response`, and SHALL return success with `insertedCount: 0`.

#### Scenario: empty insertions array is an accepted no-op

- **WHEN** the envelope is `{"insertions":[]}`
- **THEN** the route SHALL write nothing, SHALL NOT dispatch `post-response`, and SHALL return success with `insertedCount: 0`

### Requirement: Paragraph-addressed atomic splice

The route SHALL resolve insertions against a chapter snapshot read inside the per-story generation lock, using the canonical paragraph model from `numbered-paragraph-variable`: for `insertAfterParagraph` `K` with `count` numbered paragraphs, `1..count` splices the text immediately after paragraph `K`, and `0` splices at the top before paragraph 1. The final content SHALL be written atomically via `atomicWriteChapter` (write-to-temp + `Deno.rename`), so readers never observe a partial overwrite.

#### Scenario: insert after a middle paragraph

- **WHEN** the latest chapter has 4 numbered paragraphs and an insertion targets `insertAfterParagraph: 2`
- **THEN** the spliced `text` SHALL appear between paragraph 2 and paragraph 3 as its own paragraph block
- **AND** paragraphs 1, 3, and 4 SHALL retain their original text
- **AND** the general rule SHALL be: for `K` in `1..count` the `text` is spliced immediately after paragraph `K` (between paragraph `K` and paragraph `K+1`)

#### Scenario: insert at the top of the chapter

- **WHEN** an insertion targets `insertAfterParagraph: 0`
- **THEN** the spliced `text` SHALL appear before the original (visible) paragraph 1
- **AND** `K === 0` SHALL resolve to the raw start offset of the first visible paragraph, not necessarily byte 0

#### Scenario: out-of-range index aborts the whole run

- **WHEN** the latest chapter has 4 numbered paragraphs and any insertion targets `insertAfterParagraph: 9`
- **THEN** the route SHALL respond HTTP 422 `plugin-action:insert-paragraph-out-of-range`
- **AND** no insertion (including in-range entries in the same envelope) SHALL be written
- **AND** the chapter file SHALL remain byte-for-byte unchanged

#### Scenario: atomic swap visible to readers

- **WHEN** an insert run completes successfully and a concurrent reader reads the chapter file at the same moment
- **THEN** the reader SHALL observe either the full pre-insert content or the full post-insert content, never a partial overwrite

#### Scenario: abort preserves the original chapter

- **WHEN** the client cancels an insert run while the LLM stream is still flowing
- **THEN** the route SHALL NOT call `atomicWriteChapter`, the chapter file SHALL remain byte-for-byte identical to its pre-request content, SHALL emit `plugin-action:aborted` over WebSocket if connected, SHALL NOT dispatch `post-response`, and SHALL release the generation lock
- **AND** any error before the atomic rename SHALL likewise leave the chapter byte-for-byte unchanged and dispatch no `post-response`

### Requirement: Out-of-range insertions reject the whole run

Any `insertAfterParagraph` below `0` or above `count` SHALL reject the ENTIRE run with HTTP 422 `plugin-action:insert-paragraph-out-of-range`, applying no insertion (not even in-range entries from the same envelope) and leaving the chapter file byte-for-byte unchanged.

#### Scenario: in-range entries are discarded with an out-of-range sibling

- **WHEN** an envelope contains one insertion targeting paragraph 2 and another targeting paragraph 9 of a 4-paragraph chapter
- **THEN** the route SHALL respond HTTP 422 `plugin-action:insert-paragraph-out-of-range`
- **AND** the in-range insertion SHALL NOT be written

### Requirement: Zero-paragraph chapter insertion point

For a chapter whose scrubbed content has zero numbered paragraphs, `insertAfterParagraph: 0` SHALL splice at raw offset 0, while any `insertAfterParagraph > 0` SHALL be rejected with `plugin-action:insert-paragraph-out-of-range`.

#### Scenario: zero-paragraph chapter accepts only top insert

- **WHEN** the latest chapter file exists but its scrubbed content has zero numbered paragraphs (e.g. only stripped tags / whitespace)
- **THEN** an insertion with `insertAfterParagraph: 0` SHALL be spliced at raw offset 0
- **AND** any insertion with `insertAfterParagraph > 0` SHALL be rejected with `plugin-action:insert-paragraph-out-of-range`

### Requirement: Insert text is spliced byte-for-byte

`text` SHALL be spliced byte-for-byte as JSON-decoded — no `trim()`, no internal newline normalisation, no collapsing blank lines inside it. The only bytes the engine MAY add are outer separators making the chunk its own Markdown paragraph block: at most one blank line before and after, collapsing only the boundary between an existing and an added separator so no more than two consecutive newlines appear at the join.

#### Scenario: text is spliced byte-for-byte with only outer separators added

- **WHEN** an insertion `text` is the multi-line string `<imgthink>line1\nline2</imgthink>\n<image>【A】### prompt ### negativePrompt ### nlPrompt ###</image>`
- **THEN** the spliced chapter region SHALL contain that exact substring (internal newlines and the `### … ###` body preserved verbatim, no trim, no blank-line collapsing INSIDE the text)
- **AND** the JSON-decoded `text` SHALL be spliced EXACTLY as decoded
- **AND** the engine SHALL add only outer blank-line separators (at most one blank line, `\n\n`) so the chunk is its own paragraph block, with no more than two consecutive newlines at either join
- **AND** markup such as `<imgthink>…</imgthink>\n<image>…### … ###…</image>` embedded in `text` SHALL survive intact for the downstream `post-response` consumer's parser

### Requirement: Top insert resolves to the first visible paragraph

`insertAfterParagraph: 0` SHALL resolve "before paragraph 1" to the RAW `start` offset of the FIRST numbered (visible) paragraph — not necessarily byte 0 — so leading stripped-tag content remains before the spliced text. Only the zero-paragraph chapter case uses offset 0.

#### Scenario: top insert preserves leading stripped-tag content

- **WHEN** the chapter raw content begins with a stripped block (e.g. `<imgthink>…</imgthink>`) followed by visible paragraph 1, and an insertion targets `insertAfterParagraph: 0`
- **THEN** the spliced `text` SHALL be placed at the raw `start` offset of visible paragraph 1 (AFTER the leading stripped block), NOT at byte 0

### Requirement: Multi-insertion application

Multiple insertions resolving to positions in the same chapter SHALL be applied so earlier splices do not shift later resolved positions (e.g. applied in descending resolved-offset order). Two or more insertions resolving to the SAME offset SHALL be grouped, their `text` values concatenated each as its own paragraph block in `insertions` array order, and applied as a single splice at that offset, so same-offset insertions are NOT reversed.

#### Scenario: same-paragraph insertions keep array order (not reversed)

- **WHEN** the envelope contains two insertions both targeting `insertAfterParagraph: 2`, with `text` values `A` then `B` in array order
- **THEN** the chapter after the splice SHALL contain `A` before `B`, both after paragraph 2

#### Scenario: multiple insertions do not corrupt each other's positions

- **WHEN** the envelope contains insertions after paragraphs 1, 2, and 3 of a 4-paragraph chapter
- **THEN** all three `text` blocks SHALL land at their addressed positions relative to the ORIGINAL paragraph numbering, not shifted by sibling insertions

### Requirement: Insert mode post-response dispatch

After a successful non-empty insert the route SHALL re-read the full chapter file and dispatch `post-response` with `{ content: <full chapter content after insert>, chapterPath, chapterNumber, storyDir, series, name, rootDir, source: "plugin-action", pluginName }`. The `pre-write` and `response-stream` hooks SHALL NOT be dispatched in insert mode (matching `append`/`replace`).

#### Scenario: successful insert dispatches post-response with full chapter

- **WHEN** an insert run applies two insertions successfully
- **THEN** the route SHALL re-read the chapter and dispatch `post-response` with `content` equal to the full post-insert chapter, `source: "plugin-action"`, and `pluginName` set to the calling plugin
- **AND** the result SHALL be `{ chapterInserted: true, insertedCount: 2, chapterUpdated: true, chapterReplaced: false, appendedTag: null, content: <full chapter>, usage }`

#### Scenario: insert mode does not dispatch pre-write or response-stream

- **WHEN** an insert run executes
- **THEN** the `pre-write` and `response-stream` hooks SHALL NOT be dispatched

### Requirement: Insert mode result envelope fields

The route's result, in both the HTTP JSON body and the `plugin-action:done` WebSocket envelope, SHALL include `chapterInserted` and `insertedCount` alongside the existing `content`, `usage`, `chapterUpdated`, `chapterReplaced`, and `appendedTag` fields. `content` SHALL be the full chapter content after the insert, matching the append/replace convention of returning post-write chapter content.

#### Scenario: empty insert reports no change

- **WHEN** the envelope is `{"insertions":[]}`
- **THEN** the result SHALL be `{ chapterInserted: false, insertedCount: 0, chapterUpdated: false, chapterReplaced: false }`
- **AND** the two insert fields SHALL be typed `chapterInserted: boolean` and `insertedCount: number`
- **AND** `post-response` SHALL NOT be dispatched

#### Scenario: non-insert modes report no insertion

- **WHEN** a run executes in `discard`, `append`, `replace`, or an `appendTag` write mode
- **THEN** the result SHALL report `chapterInserted: false` and `insertedCount: 0`

### Requirement: Insert mode errors surface identically across transports

The insert-mode error slugs (`plugin-action:invalid-insert-combo`, `plugin-action:invalid-insert-payload`, `plugin-action:insert-paragraph-out-of-range`, `plugin-action:no-chapter`, `plugin-action:concurrent-generation`) and their HTTP status codes SHALL surface identically across transports: as the HTTP response body for the plain-HTTP path and as the `plugin-action:error` terminal WebSocket envelope's `problem` for the WebSocket path.

#### Scenario: insert errors surface identically over HTTP and WebSocket

- **WHEN** an insert run fails with any insert-mode error slug (e.g. `plugin-action:invalid-insert-payload`)
- **THEN** the plain-HTTP path SHALL return that slug + status code in the response body
- **AND** the WebSocket path SHALL emit `plugin-action:error` whose `problem` carries the same slug + status code

### Requirement: Insert mode single-snapshot, lock-held ordering

In insert mode the route SHALL acquire the per-story generation lock once via `tryMarkGenerationActive(series, name)` and hold it across the whole insert sequence. The highest-numbered chapter SHALL be read ONCE so the rendered `numbered_paragraphs` and the splice resolution share one snapshot. An already-held lock SHALL yield HTTP 409 `plugin-action:concurrent-generation` without file reads or writes, and the lock SHALL be released in a `finally` block.

#### Scenario: concurrent generation is rejected

- **WHEN** an insert request arrives while the per-story generation lock is already held (e.g. an active chat generation)
- **THEN** the route SHALL respond HTTP 409 `plugin-action:concurrent-generation` and SHALL NOT read or write the chapter file

#### Scenario: numbered_paragraphs and splice resolution share one snapshot

- **WHEN** an insert run renders `numbered_paragraphs` showing 4 paragraphs and the LLM returns `insertAfterParagraph: 4`
- **THEN** resolution SHALL use the SAME 4-paragraph segmentation rendered into the prompt (read once inside the lock), NOT a fresh re-read
- **AND** the index `4` SHALL resolve in-range even though no file re-read occurs between render and splice
- **AND** concurrent edits SHALL therefore never mis-resolve a valid model response

#### Scenario: lock released on success, error, and abort

- **WHEN** an insert run completes, fails, or is aborted
- **THEN** the per-story generation lock SHALL be released in all three cases

#### Scenario: insert pipeline steps run in order under one lock

- **WHEN** an insert run proceeds
- **THEN** the route SHALL read the latest chapter, render `numbered_paragraphs`, stream the LLM response, dispatch `insert-transform`, parse the envelope, splice the snapshot bytes, call `atomicWriteChapter`, re-read and dispatch `post-response`, and release the lock, in that order
