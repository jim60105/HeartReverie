# Chapter Editing

## Purpose

Provides CRUD-style management of existing chapters and story branching. Covers editing the content of any past chapter, rewinding a story by truncating trailing chapters, and forking a story at a chosen chapter into a new story directory. Includes backend API endpoints, path safety, atomic file operations, concurrency guarding against active LLM generation, and the frontend UI composable + controls exposed in `ChapterContent.vue`.

## Requirements

### Requirement: Edit an existing chapter

The server SHALL expose `PUT /api/stories/:series/:name/chapters/:number`, accepting `{ content: string }` and atomically replacing the existing chapter file `NNN.md`. Path parameters SHALL be validated with `validateParams` and resolved with `safePath()`, with `:number` a positive integer. A missing chapter SHALL return HTTP 404, valid input SHALL return HTTP 200 with `{ number, content }`, and malformed or non-string input SHALL return HTTP 400 without touching the filesystem.

#### Scenario: Replace an existing chapter's content
- **WHEN** a client sends `PUT /api/stories/alpha/tale/chapters/2` with body `{ "content": "new text" }` and `002.md` exists
- **THEN** the server SHALL atomically replace `002.md` with `new text` and return HTTP 200 with `{ "number": 2, "content": "new text" }`; WebSocket subscribers of `alpha/tale` whose 1-second poller next ticks will observe the new on-disk state and the existing polling path will push a `chapters:content` message when the edit targets the last chapter
- **AND** the atomic write SHALL use a temporary file in the same directory (e.g. `NNN.md.tmp-<uuid>`) renamed over the target with `rename`, the endpoint SHALL NOT broadcast a WebSocket message directly, and the request SHALL pass through the global 1 MiB body limit and the standard `X-Passphrase` authentication middleware
- **AND** `:number` SHALL be zero-padded to three digits before lookup, so chapter 2 resolves to `002.md`

#### Scenario: Edit a chapter that does not exist
- **WHEN** a client sends `PUT /api/stories/alpha/tale/chapters/9` and `009.md` is missing
- **THEN** the server SHALL NOT create the file and SHALL return HTTP 404 with an RFC 9457 Problem Details body

#### Scenario: Edit rejected while generation is active
- **WHEN** a client sends `PUT /api/stories/alpha/tale/chapters/3` while `executeChat()` is actively streaming into the same story
- **THEN** the server SHALL return HTTP 409 with an RFC 9457 Problem Details body describing the active generation and SHALL NOT modify any file

#### Scenario: Invalid chapter number
- **WHEN** the `:number` path segment is not a positive integer (e.g., `abc`, `0`, `-1`)
- **THEN** the server SHALL return HTTP 400 without touching the filesystem

#### Scenario: Malformed JSON body is rejected
- **WHEN** a client sends `PUT /api/stories/alpha/tale/chapters/2` with a body that is not valid JSON (e.g., a truncated payload or invalid syntax)
- **THEN** the server SHALL return HTTP 400 with an RFC 9457 Problem Details body and SHALL NOT touch the filesystem

#### Scenario: Non-string content field is rejected
- **WHEN** a client sends `PUT /api/stories/alpha/tale/chapters/2` with body `{ "content": 123 }` or `{ "content": null }` or a body missing the `content` field entirely
- **THEN** the server SHALL return HTTP 400 with an RFC 9457 Problem Details body and SHALL NOT touch the filesystem

### Requirement: Rewind a story by truncating trailing chapters

The server SHALL expose `DELETE /api/stories/:series/:name/chapters/after/:number`, deleting every chapter file whose numeric value strictly exceeds `:number` and returning HTTP 200 with `{ deleted: number[] }` in ascending order. `:number` SHALL be a non-negative integer, where `0` deletes all chapters. Deletion SHALL run in descending numeric order so a partial failure leaves the lowest prefix intact, and an active generation for the story SHALL yield HTTP 409.

#### Scenario: Rewind keeps chapters 1..N and removes the rest
- **WHEN** a client sends `DELETE /api/stories/alpha/tale/chapters/after/2` and the directory contains `001.md`, `002.md`, `003.md`, `004.md`
- **THEN** the server SHALL remove `004.md` then `003.md` and return HTTP 200 with `{ "deleted": [3, 4] }`; subscribed WebSocket clients will receive `chapters:updated` with `count: 2` via the next tick of the existing 1-second poller in `writer/routes/ws.ts`
- **AND** each deleted entry SHALL be an `MMM.md` chapter file whose numeric stem `MMM` is strictly greater than `:number`

#### Scenario: Rewind with number 0 clears the story
- **WHEN** a client sends `DELETE /api/stories/alpha/tale/chapters/after/0` and chapters `001.md`..`003.md` exist
- **THEN** the server SHALL remove all three files and return HTTP 200 with `{ "deleted": [1, 2, 3] }`

#### Scenario: Rewind is a no-op when no chapters exceed the threshold
- **WHEN** a client sends `DELETE /api/stories/alpha/tale/chapters/after/5` and only `001.md`..`003.md` exist
- **THEN** the server SHALL return HTTP 200 with `{ "deleted": [] }`; because no files changed on disk, the existing 1-second polling in `writer/routes/ws.ts` will not observe a change and subscribers will receive no new message

#### Scenario: Rewind rejected during active generation
- **WHEN** a client sends `DELETE /api/stories/alpha/tale/chapters/after/2` while `executeChat()` is streaming into that story
- **THEN** the server SHALL return HTTP 409 and SHALL NOT delete any files

#### Scenario: Invalid rewind number rejected
- **WHEN** the `:number` path segment is non-numeric or negative
- **THEN** after `validateParams` and `safePath()` validation the server SHALL return HTTP 400 without touching the filesystem

### Requirement: Shared last-chapter deletion helper guarded against active generation

The backend SHALL provide one helper `deleteLastChapter(dirPath)` in `writer/lib/story-chapter-io.ts` that lists chapter files via `listChapterFiles()`, removes the highest-numbered `NNN.md` and sidecars, prunes its usage record, and returns `{ ok: true, deleted }` or `{ ok: false, reason: "no-chapters" }`, throwing otherwise. The `.../chapters/last` route SHALL take the lock with `tryMarkGenerationActive`, or answer 409, and delegate, mapping `no-chapters` to 404 and success to 200.

#### Scenario: DELETE last chapter is rejected during active generation
- **WHEN** a client sends `DELETE /api/stories/alpha/tale/chapters/last` while a generation is active for `alpha/tale` (the registry refcount for `"alpha/tale"` is greater than zero)
- **THEN** the server SHALL return HTTP 409 with an RFC 9457 Problem Details body describing the active generation and SHALL NOT delete any file

#### Scenario: DELETE last chapter succeeds when idle
- **WHEN** a client sends `DELETE /api/stories/alpha/tale/chapters/last` with no active generation and the directory contains `001.md` and `002.md`
- **THEN** the server SHALL remove `002.md` and its sidecar artifacts, prune the chapter-2 usage record, and return HTTP 200 with `{ "deleted": 2 }`
- **AND** the sidecar artifacts SHALL be `002-state.yaml`, `002-state-diff.yaml`, and `current-status.yaml`, each removed best-effort without failing when absent, and the usage record SHALL be pruned via `pruneUsage(dirPath, lastNum - 1)`
- **AND** the route SHALL NOT re-implement chapter listing, file removal, sidecar cleanup, or usage pruning inline

#### Scenario: DELETE last chapter when no chapters exist
- **WHEN** a client sends `DELETE /api/stories/alpha/tale/chapters/last` and the directory contains no chapter files
- **THEN** the server SHALL return HTTP 404 with an RFC 9457 Problem Details body and SHALL NOT modify any file

#### Scenario: Helper reports no-chapters without throwing
- **WHEN** `deleteLastChapter(dirPath)` is invoked for a directory that exists but contains no `NNN.md` chapter files
- **THEN** the helper SHALL return `{ ok: false, reason: "no-chapters" }` and SHALL NOT throw
- **AND** the helper MAY live in a dedicated module with identical behavior if importing `pruneUsage` would create an import cycle, and SHALL throw on filesystem errors other than the best-effort sidecar cleanups

#### Scenario: Helper return type and route delegation
- **WHEN** `deleteLastChapter(dirPath)` succeeds on a story with at least one chapter
- **THEN** it SHALL return `{ ok: true, deleted: <number> }` after removing the `NNN-state.yaml` and `NNN-state-diff.yaml` sidecars
- **AND** the `DELETE /api/stories/:series/:name/chapters/last` route (the `name/chapters/last` suffix) SHALL call `deleteLastChapter()`, acquire the lock first with `tryMarkGenerationActive(series, name)` and release it in a `finally`, and respond HTTP 200 with `{ deleted: <number> }`

### Requirement: Branch a story at a chosen chapter

The server SHALL expose `POST /api/stories/:series/:name/branch`, forking a story by copying chapters up to `fromChapter` into a new directory. The body SHALL be `{ fromChapter: number, newName?: string }`, with `fromChapter` a positive integer within the existing chapters and `newName` validated by `isValidParam()`. Invalid requests SHALL return HTTP 400, a missing source 404, and an existing destination 409; story-scoped lore, `_config.json`, and filtered images SHALL be copied best-effort.

#### Scenario: Branch creates a new story with chapters up to the branch point
- **WHEN** a client sends `POST /api/stories/alpha/tale/branch` with body `{ "fromChapter": 2, "newName": "tale-alt" }` and `tale/` contains `001.md`..`004.md`
- **THEN** the server SHALL create `playground/alpha/tale-alt/` containing exact copies of `001.md` and `002.md`, SHALL NOT copy `003.md` or `004.md`, and SHALL return HTTP 201 with `{ "series": "alpha", "name": "tale-alt", "copiedChapters": [1, 2] }`
- **AND** each copied chapter SHALL be written atomically (temp file + `rename` in the destination directory), and `copiedChapters` SHALL be an array of copied chapter numbers
- **AND** the copied range SHALL be `001.md` through `NNN.md` inclusive where `N = fromChapter`, and the HTTP 201 body shape SHALL be `{ series, name, copiedChapters }`

#### Scenario: Branch auto-generates a name when newName is omitted
- **WHEN** a client sends `POST /api/stories/alpha/tale/branch` with body `{ "fromChapter": 1 }`
- **THEN** the server SHALL create a new story directory named `<originalName>-branch-<unixMillis>` (`tale-branch-<unixMillis>` here), copy `001.md` into it, and return the generated name in the response

#### Scenario: Branch copies story-scoped lore only
- **WHEN** a client branches a story that contains `tale/_lore/world.md` and the series also has `playground/alpha/_lore/people.md`
- **THEN** the new story directory SHALL contain `_lore/world.md` and SHALL NOT contain `people.md`; the series-level `_lore/` directory SHALL be unchanged
- **AND** the story-scoped `_lore/` SHALL be recursively copied so the branch is self-contained, while series-level and global lore SHALL remain shared by reference

#### Scenario: Branch copies _config.json
- **WHEN** a client branches a story that contains `_config.json` with LLM overrides
- **THEN** the destination story SHALL contain an identical `_config.json`

#### Scenario: Branch copies _config.json best-effort
- **WHEN** a client branches a story that does NOT contain `_config.json`
- **THEN** the branch operation SHALL succeed without error and the destination SHALL not contain `_config.json`

#### Scenario: Branch copies filtered image metadata excluding generating entries
- **WHEN** a client sends `POST /api/stories/alpha/tale/branch` with `{ "fromChapter": 2 }` and `_images/_metadata.json` contains entries for chapters 1 (status: ready), 2 (status: generating), and 2 (status: ready)
- **THEN** the destination `_images/_metadata.json` SHALL contain the chapter 1 ready entry and the chapter 2 ready entry, but SHALL NOT contain the chapter 2 generating entry
- **AND** the filter SHALL be `entry.chapter <= fromChapter AND entry.status !== "generating"`, because no generation worker exists in the branched story and generating entries would leave permanently stuck UI spinners, and the filtered metadata SHALL be written only when at least one entry passes
- **AND** the filtered metadata SHALL be written to `<destDir>/_images/_metadata.json`

#### Scenario: Branch copies image files referenced by filtered metadata
- **WHEN** a client branches at `fromChapter: 2` and filtered metadata contains entries with filenames `001-001.avif` and `002-001.avif`
- **THEN** the destination `_images/` SHALL contain `001-001.avif` and `002-001.avif` copied from the source
- **AND** files SHALL be copied from `<srcDir>/_images/` using the `filename` field of each filtered metadata entry

#### Scenario: Branch skips image file that does not exist on disk
- **WHEN** filtered metadata references `001-001.avif` but that file does not exist in `_images/`
- **THEN** the branch operation SHALL skip that file silently and continue copying other referenced files
- **AND** all image and config copy operations SHALL be best-effort: `ENOENT` SHALL be silently ignored, and other errors SHALL be logged at warn level without failing the branch
- **AND** this best-effort treatment SHALL cover all `images/config` copy operations

#### Scenario: Branch skips images when _images directory does not exist
- **WHEN** a client branches a story that has no `_images/` directory
- **THEN** the branch operation SHALL succeed without error and the destination SHALL not contain an `_images/` directory

#### Scenario: Branch does not create _images when no entries qualify
- **WHEN** a client branches at `fromChapter: 1` but all image metadata entries either have `chapter > 1` or `status: "generating"`
- **THEN** the destination SHALL NOT contain an `_images/` directory

#### Scenario: Branch fails when destination already exists
- **WHEN** a client sends `POST /api/stories/alpha/tale/branch` with `newName: "existing"` and `playground/alpha/existing/` already exists
- **THEN** the server SHALL return HTTP 409 and SHALL NOT modify the existing directory
- **AND** the destination SHALL be created with `mkdir(..., { recursive: false })`

#### Scenario: Branch rejects reserved or invalid new names
- **WHEN** the request body contains `newName` equal to `_hidden`, `.secret`, `..`, an empty string, or a name containing path separators
- **THEN** the server SHALL return HTTP 400 and SHALL NOT create any directory

#### Scenario: Branch rejects fromChapter exceeding the highest existing chapter
- **WHEN** the client sends `{ "fromChapter": 10 }` but the story only has `001.md`..`003.md`
- **THEN** the server SHALL return HTTP 400 with a Problem Details body describing the out-of-range value

#### Scenario: Branch rejects non-positive fromChapter
- **WHEN** the client sends `{ "fromChapter": 0 }`, `{ "fromChapter": -1 }`, or a non-integer `fromChapter`
- **THEN** the server SHALL return HTTP 400 with a Problem Details body and SHALL NOT create any directory

#### Scenario: Branch rejects malformed JSON body
- **WHEN** the client sends a request body that is not valid JSON, omits `fromChapter`, or supplies a non-string `newName`
- **THEN** the server SHALL return HTTP 400 with a Problem Details body and SHALL NOT create any directory

#### Scenario: Branch returns 404 when the source story does not exist
- **WHEN** a client sends `POST /api/stories/alpha/missing/branch` with a valid body but `playground/alpha/missing/` does not exist
- **THEN** the server SHALL return HTTP 404 with a Problem Details body and SHALL NOT create any directory

#### Scenario: Branch cleans up on partial failure
- **WHEN** the destination directory is created but copying the second chapter fails (e.g., I/O error)
- **THEN** the server SHALL recursively remove the destination directory and return HTTP 500 with a Problem Details body

### Requirement: Frontend exposes edit, rewind, and branch actions per chapter

The reader frontend SHALL provide a per-chapter action toolbar with Edit (an inline textarea pre-populated with the current content), Rewind to here, and Branch from here. `reader-src/src/composables/useChapterActions.ts` SHALL expose async `editChapter(number, content)`, `rewindAfter(number)`, and `branchFrom(number, newName?)`, each authenticating via `useAuth().getAuthHeaders()` and surfacing backend errors. These controls SHALL be unconditionally available in backend mode.

#### Scenario: Action toolbar exposes all three controls
- **WHEN** the reader displays a chapter in backend mode
- **THEN** the toolbar SHALL render Edit, Rewind to here, and Branch from here controls, and clicking Edit SHALL open an inline textarea pre-populated with the current chapter content
- **AND** the composable functions SHALL authenticate via `useAuth().getAuthHeaders()` and surface backend error responses to the caller
- **AND** the toolbar SHALL be rendered by `reader-src/src/components/ChapterContent.vue`

#### Scenario: Controls are available unconditionally
- **WHEN** the reader runs in backend mode, the only reader mode
- **THEN** all three controls SHALL be available because backend mode supports all three mutations

#### Scenario: Save action delegates to chapter navigation
- **WHEN** the user submits the inline editor opened from the toolbar
- **THEN** the Save path SHALL call `useChapterNav().refreshAfterEdit(targetChapter)` and SHALL NOT call `reloadToLast()`
- **AND** the subsequent sidebar relocation SHALL be handled by the watch defined in the `vue-component-architecture` spec

### Requirement: Frontend navigation after chapter mutations

After a successful edit the frontend SHALL call `refreshAfterEdit(targetChapter)` rather than `reloadToLast()`, so the user stays on the edited chapter. After a successful rewind it SHALL reload the chapter list and navigate to the new last chapter via `reloadToLast()`, and after a successful branch it SHALL navigate to the newly created story via Vue Router.

#### Scenario: Edit flow updates content and stays on the edited chapter
- **WHEN** the user clicks "Edit" on chapter 2, modifies the text, and clicks "Save"
- **THEN** the frontend SHALL call `PUT /api/stories/:series/:name/chapters/2`, and on HTTP 200 SHALL call `useChapterNav().refreshAfterEdit(2)`. After the call resolves, `currentIndex` SHALL correspond to chapter 2 (not the last chapter), the URL SHALL be `/<series>/<story>/chapter/2`, and `<ChapterContent>` SHALL have re-rendered chapter 2 with all plugin `frontend-render` and `chapter:render:after` hooks dispatched
- **AND** the call site SHALL be `useChapterNav().refreshAfterEdit(targetChapter)`

#### Scenario: Edit flow re-renders even on byte-identical save
- **WHEN** the user opens the editor on chapter 3, makes no changes, clicks "Save", and the server returns the unchanged content
- **THEN** `refreshAfterEdit(3)` SHALL invalidate the rendered chapter view (via `triggerRef` on `currentContent` plus a `renderEpoch` increment, as defined in the `chapter-navigation` spec), so that when `<ChapterContent>` next renders, `tokens` is re-evaluated and plugins that mutate tokens (e.g. `chapter:render:after` decorators) re-apply their effects
- **AND** the markdown rendering pipeline SHALL re-run and the plugin `frontend-render` and `chapter:render:after` hooks SHALL be dispatched even though the new content is byte-identical, and the `ContentArea.vue` sidebar relocation watch SHALL re-run in the same cycle so newly produced `.plugin-sidebar` panels move into `<Sidebar>`
- **AND** that relocation watch is the one defined in the `vue-component-architecture` spec

#### Scenario: Edit flow does not call reloadToLast
- **WHEN** the user saves an edit on any chapter
- **THEN** `ChapterContent.vue#saveEdit` SHALL NOT call `useChapterNav().reloadToLast()`; it SHALL call `refreshAfterEdit(targetChapter)`

#### Scenario: Rewind confirms before deleting
- **WHEN** the user clicks "Rewind to here" on chapter 2 and confirms the action
- **THEN** the frontend SHALL call `DELETE /api/stories/:series/:name/chapters/after/2`, and on HTTP 200 SHALL reload the chapter list and navigate to chapter 2 via `reloadToLast()`

#### Scenario: Branch navigates to the new story
- **WHEN** the user clicks "Branch from here" on chapter 3 and submits the dialog
- **THEN** the frontend SHALL call `POST /api/stories/:series/:name/branch` with `fromChapter: 3`, and on HTTP 201 SHALL navigate via Vue Router to the named `chapter` route `/:series/:story/chapter/:chapter` (resolving to `/:series/<newName>/chapter/3` — the actual path pattern registered in `reader-src/src/router/index.ts`)

### Requirement: A resend replaces the last chapter only when it completes

A resend SHALL replace chapter N on either transport only when its transaction completes with a normal answer or an accepted incomplete answer. Prompt assembly, hooks and chapter listing SHALL exclude the old version during generation. The generation lock SHALL cover set-aside through commit or rollback, including any failed recovery attempt.

#### Scenario: Completed resend
- **GIVEN** a story with the chapters 1 and 2 and their companion files
- **WHEN** a resend completes
- **THEN** `002.md` SHALL contain only the new version, the files of chapter 1 SHALL be unchanged, and `_usage.json` SHALL contain no record of the old chapter 2

#### Scenario: What the prompt is built from
- **WHEN** a resend builds the prompt
- **THEN** the story directory SHALL contain neither `002.md`, `002-state.yaml`, `002-state-diff.yaml` nor the `current-status.yaml` from before the resend, and `_usage.json` SHALL contain no record of chapter 2
- **AND** a plugin MAY rebuild `current-status.yaml` from the remaining chapters

#### Scenario: Story without chapters
- **WHEN** a resend is requested for a story that has no chapter, over either transport
- **THEN** it SHALL behave like a normal message and write chapter 1

#### Scenario: Another generation is running
- **WHEN** a resend is requested while a generation is active for the story
- **THEN** it SHALL be refused with the code `concurrent` (HTTP 409), and no file SHALL change

#### Scenario: Another request is building its prompt
- **WHEN** a resend is requested while a chat or continue request for the story builds its prompt
- **THEN** it SHALL be refused in the same way, so the other request never sees the story while a chapter is set aside

#### Scenario: Accepted incomplete answer
- **WHEN** a provider filters a replacement or delivery ends early with a nonblank story body after stream processing
- **THEN** the server SHALL commit the received body at N with its incomplete reason, replacing the old version and usage as for a normal answer

### Requirement: A resend that does not complete restores the old chapter

A replacement transaction without an accepted result SHALL restore the previous chapter and companions before reporting failure and releasing its lock. If restoration fails, recovery protections SHALL apply. A resend without a chapter to replace SHALL follow ordinary send semantics.

#### Scenario: Failure before the first text
- **WHEN** a resend fails because the template cannot be rendered, or because the provider refuses the request
- **THEN** every file of the story SHALL have its content from before the resend

#### Scenario: Provider breaks off
- **WHEN** the provider sends an explicit error event, or no nonblank story text survives, even with a final mark or a filter signal
- **THEN** every file of the story SHALL have its content from before the resend, and the partial text SHALL be gone

#### Scenario: Content filter cuts the answer off
- **WHEN** the provider delivers story text and ends the answer to a resend with the `finish_reason` `content_filter`, or with a `response.incomplete` whose `incomplete_details.reason` is `content_filter`
- **THEN** the replacement SHALL be committed with `incompleteReason: "content_filter"`
- **AND** a following `[DONE]`, a stop or a lost connection SHALL NOT change this

#### Scenario: Answer ends at the token limit
- **WHEN** the provider ends the answer to a resend with body text because of the token limit (`length` or `max_output_tokens`)
- **THEN** the resend SHALL count as completed without an incomplete reason

#### Scenario: User stops the resend
- **WHEN** the user aborts a resend before a provider terminal event, or the connection that requested it closes meanwhile
- **THEN** every file of the story SHALL have its content from before the resend, and a following resend SHALL be accepted

#### Scenario: Stop comes after the last text
- **WHEN** the user aborts a resend, or its connection closes, after the final mark of an answer that the content filter did not cut off has arrived, for example while a `post-response` handler runs
- **THEN** the resend SHALL complete, and the new version SHALL stay

#### Scenario: Interrupted upstream
- **WHEN** the provider stream ends without a final mark or reading it fails without client cancellation after usable text
- **THEN** the replacement SHALL commit with `incompleteReason: "interrupted"`

#### Scenario: Unknown incomplete reason
- **WHEN** a Responses incomplete event with missing or unrecognized reason follows usable text, even if a generic terminator follows
- **THEN** the replacement SHALL commit with `incompleteReason: "provider_incomplete"`

#### Scenario: No usable output
- **WHEN** only reasoning, a user wrapper, blank deltas or text removed by the stream hook remains
- **THEN** the server SHALL reject replacement and restore the originals, including any previous incomplete status

#### Scenario: Failure outside upstream reading
- **WHEN** a replacement write, synchronization, marker publication or pre-commit operation fails after receiving text
- **THEN** the server SHALL withhold success and roll back or retain protected recovery state

### Requirement: Interrupted resends are recovered

A writable server SHALL recover authenticated pending resends before accepting requests, restoring originals before commit and keeping replacements after commit. It SHALL follow no links and leave unverified state untouched. Failure in one story SHALL be logged without blocking startup or other stories. Chat and continue SHALL retry recovery under lock before proceeding. Reader-only startup SHALL NOT perform recovery.

#### Scenario: Process ends at any point before the new version is final
- **WHEN** the process ends during an owned resend at any step of setting the old chapter aside, writing the new one or restoring the old one, and the server starts again
- **THEN** the chapter and its companion files SHALL have their content from before the resend

#### Scenario: Process ends after the new version is final
- **WHEN** the process ends during authenticated cleanup while it deletes the old chapter, and the server starts again
- **THEN** the new version SHALL stay, and the rest of the old one SHALL be deleted

#### Scenario: One story cannot be recovered
- **WHEN** the files of one story cannot be moved back at the start
- **THEN** the server SHALL log an error, recover the other stories and start

#### Scenario: Directory that cannot be read
- **WHEN** the data directory contains a directory that the server may not read, such as `lost+found`
- **THEN** the server SHALL recover the other stories and start

#### Scenario: Directory name is insufficient
- **WHEN** either reserved name holds a link, unrelated data, legacy files, a forged marker, or a record copied from another story
- **THEN** startup, retry and a new resend SHALL preserve every entry and link target without moving or deleting anything in that story

#### Scenario: Invalid inventory
- **WHEN** an otherwise recognized transaction contains an unexpected entry, changed backup, ambiguous duplicate chapter, unsafe destination other than a rebuilt status file, or invalid phase
- **THEN** recovery SHALL fail before changing any story file or cleaning any backup, even when the inconsistency occurs at the last item

#### Scenario: Read-only restart
- **WHEN** a reader-only server starts with pending or committed work
- **THEN** all recovery evidence and story files SHALL remain unchanged

#### Scenario: Replacement cannot be verified
- **WHEN** committed cleanup finds the replacement missing, linked, substituted or modified
- **THEN** it SHALL preserve the remaining original files and recovery record without restoring over the live destination

#### Scenario: Recovery outside public listings
- **WHEN** a valid dot-prefixed story omitted from public listings has an authenticated pending record
- **THEN** writable startup SHALL recover it before listening

#### Scenario: Preparation loses a destination
- **WHEN** a destination becomes occupied after an earlier original moved and before preparation returns
- **THEN** the server SHALL preserve the occupant, restore every provably restorable original if the inventory is safe, and otherwise retain recovery evidence and block writes

### Requirement: Protect chapters from racing an active generation

The server SHALL maintain a per-story active-generation registry as a `Map<string, number>` keyed by `"<series>/<name>"`, whose refcount is incremented before the SSE stream opens and decremented in a `finally` covering completion, errors, and `chat:abort`, removing the entry at zero. Edit, rewind and branch handlers SHALL acquire the same lock with `tryMarkGenerationActive` immediately before they change or copy chapters, release it in a `finally`, and return HTTP 409 when acquisition fails.

#### Scenario: Atomic guarantee applies when a generation acquires the lock between the edit's check and its write
- **WHEN** a reproducing (red) test demonstrates that a concurrent generation acquires the lock for `alpha/tale` between the edit route's early `isGenerationActive` check and its write, and the edit would otherwise proceed under that active lock
- **THEN** the atomic acquire-with-`finally` requirement SHALL apply: the edit handler SHALL acquire the lock via `tryMarkGenerationActive` immediately before its mutation, return HTTP 409 without writing when acquisition fails, and release the lock in a `finally`
- **AND** this closes the `TOCTOU` race, with the handler acquiring via `tryMarkGenerationActive(series, name)`, and the PUT mutation SHALL be `stat` + `atomicWriteChapter` + state-file cleanup

#### Scenario: Race not reproducible — no behavior change required
- **WHEN** neither the Hono test harness nor direct sequencing can demonstrate an interleaving where the edit write proceeds under an active generation lock
- **THEN** this change SHALL be marked **not reproducible**, abandoned/closed, and NOT archived, the atomic-locking requirement SHALL NOT be adopted speculatively, and the existing early-check behavior SHALL remain unchanged

#### Scenario: Registry entry is cleared after normal stream completion
- **WHEN** `executeChat()` finishes streaming a chapter for `alpha/tale` and it was the only active generation for that story
- **THEN** the refcount for `"alpha/tale"` SHALL drop to zero, the entry SHALL be removed from the map, and a subsequent `PUT .../chapters/:number` SHALL proceed

#### Scenario: Registry entry is cleared after chat:abort
- **WHEN** a client sends a WebSocket `chat:abort` during the only active generation for `alpha/tale`
- **THEN** the refcount for `"alpha/tale"` SHALL drop to zero and the entry SHALL be removed from the map after the abort handler runs, even though generation did not complete normally

#### Scenario: Overlapping generations keep the story locked until the last one finishes
- **WHEN** two generations for `alpha/tale` overlap in time and the first one completes (or is aborted) while the second is still streaming
- **THEN** the refcount SHALL drop from `2` to `1` but the entry SHALL remain in the map, and a `PUT .../chapters/:number` or `DELETE .../chapters/after/:number` sent in that window SHALL still be rejected with HTTP 409
- **AND** a plain `Set<string>` SHALL be insufficient because the first generation's `finally` would delete the key while the second is still writing, whereas the refcount reflects whether any generation is still streaming
- **AND** the refcount SHALL be maintained by `writer/lib/chat-shared.ts` around each generation

#### Scenario: Concurrent edit is rejected during generation
- **WHEN** the registry has a refcount ≥ 1 for `"alpha/tale"` and a client sends `PUT /api/stories/alpha/tale/chapters/1`
- **THEN** the server SHALL respond HTTP 409 with `type`, `title`, `status: 409`, and a `detail` field referencing the active generation
- **AND** the guard SHALL consult `isGenerationActive(series, name)`

#### Scenario: Generation acquired after the early check still blocks the write
- **WHEN** a `PUT /api/stories/alpha/tale/chapters/1` passes its early `isGenerationActive` check and then parks on body parsing, and a generation acquires the lock for `alpha/tale` before the PUT reaches its write
- **THEN** the PUT's `tryMarkGenerationActive` acquisition SHALL fail and the server SHALL return HTTP 409 without writing the chapter file
- **AND** the early read SHALL be an optimization only and SHALL NOT be the sole guard, closing the check-then-write window in which a `chat:send` could otherwise silently lose the edit or the streamed content
- **AND** the early check SHALL be a cheap fast-fail before `request/body` parsing

#### Scenario: Concurrent edits to the same story serialize
- **WHEN** two `PUT /api/stories/alpha/tale/chapters/:number` requests for the same story overlap in time
- **THEN** while the first holds the lock the second SHALL receive HTTP 409, and after the first releases the lock in its `finally` a subsequent edit SHALL proceed
- **AND** the lock SHALL be the same registry instance the chat path acquires via `runUnderGenerationLock`, so an edit cannot proceed while a generation streams into the same story and vice versa

#### Scenario: Lock is released on the mutation's error path
- **WHEN** a `PUT` or rewind handler acquires the lock and the mutation throws (e.g. `stat` fails or a write error occurs)
- **THEN** the handler's `finally` SHALL call `clearGenerationActive(series, name)` so the story is not left permanently locked

#### Scenario: Branch during a generation
- **WHEN** a client branches a story while a generation is active for that story
- **THEN** the server SHALL return HTTP 409 and SHALL NOT create the directory of the new story

#### Scenario: Generation during a branch
- **WHEN** a generation for the source story starts while the server copies its files
- **THEN** the generation SHALL be refused like one that starts during another generation
- **AND** the lock SHALL be free again after the branch has succeeded or failed

### Requirement: Recovery before story mutations

The server SHALL hold the story generation lock through recovery and each core mutation or branch copy. Unresolved recovery SHALL prevent the operation and any provider request. HTTP SHALL report 409 and WebSocket SHALL return the correlated operation error.

#### Scenario: Mutation after a failed restart
- **WHEN** an edit, delete-last, rewind, initialization, branch, story configuration, story lore or story template write, chat, resend, continue or plugin prompt targets unresolved state
- **THEN** the server SHALL preserve ambiguous data, perform no requested write or copy, and release its lock

#### Scenario: Retry can now restore
- **WHEN** an owned rollback can finish before the next edit
- **THEN** the edit SHALL operate on the restored chapter and survive the next restart

#### Scenario: Branch race
- **WHEN** the source or destination is locked by another operation
- **THEN** the copy SHALL fail without creating or changing a destination or releasing another operation’s lock

#### Scenario: Reader-only routes
- **WHEN** a reader-only request would otherwise run recovery
- **THEN** the server SHALL enforce existing denials before recovery and leave the story untouched

#### Scenario: Linked write target
- **WHEN** a chapter, nested lore parent, companion or branch copy source links into a different story
- **THEN** the operation SHALL refuse the linked path without modifying either story or copying linked content

### Requirement: One chapter number throughout resend

For a resend the original highest chapter number SHALL determine the rendered fragment variable, plugin chapter context and replacement number over HTTP and WebSocket. With no chapter the same request SHALL take the normal first-send path.

#### Scenario: Gap and empty predecessor
- **WHEN** a story with chapter 1, empty chapter 4 and chapter 9 resends
- **THEN** the prompt fragment, dynamic variable provider, chapter-aware hooks, file and usage SHALL target 9, history SHALL exclude 9, and 4 SHALL stay empty

#### Scenario: Empty target
- **WHEN** the highest file is empty and has a gap before it
- **THEN** resending SHALL use that file’s number and leave earlier chapters unchanged

#### Scenario: Missing or empty story
- **WHEN** a valid resend reaches a missing directory or one with zero chapters on either transport
- **THEN** the provider SHALL receive a first-round prompt and its successful answer SHALL produce chapter 1 with the ordinary success response and no replacement transaction

### Requirement: Durable incomplete chapter indication

The reader SHALL identify a committed incomplete chapter and its reason after either transport succeeds and after reopening it. The indication SHALL stay separate from story text and usage.

#### Scenario: Reopen after restart
- **WHEN** an author reopens a retained answer without token usage
- **THEN** single and batch chapter reads and the reader SHALL still identify the incomplete reason without adding text to prompts or exports

#### Scenario: Later replacement
- **WHEN** a full resend succeeds or another partial resend replaces the chapter
- **THEN** the reader SHALL show only the new result’s status, even when the content is identical

#### Scenario: Navigation and removal
- **WHEN** a user changes chapter, deletes it, rewinds past it or creates a new chapter at that number
- **THEN** the indication SHALL NOT follow the chapter number to unrelated text

#### Scenario: Interrupted marker cleanup
- **WHEN** a full edit or plugin rewrite publishes a new revision but cleanup of the former incomplete indication fails
- **THEN** the new revision SHALL read as complete after restart, including when the text is unchanged

### Requirement: The status file may be rebuilt during a resend

While a resend is pending, the server SHALL accept a new `current-status.yaml` in the story directory if it is a regular file with one link. Completion SHALL keep it. Rollback and recovery SHALL replace it with the version from before the resend, or remove it if there was none. This exception SHALL NOT apply to any other file.

#### Scenario: Plugin rebuilds the status and the resend completes
- **WHEN** a `prompt-assembly` handler writes `current-status.yaml` during a resend that then completes
- **THEN** the new chapter SHALL be committed and the rebuilt status SHALL stay

#### Scenario: Plugin rebuilds the status and the resend fails
- **WHEN** a `prompt-assembly` handler writes `current-status.yaml` and the resend then fails or is aborted
- **THEN** every file of the story SHALL have its content from before the resend, and a following resend SHALL be accepted

#### Scenario: No status before the resend
- **WHEN** the story had no `current-status.yaml`, a plugin writes one during a resend, and the resend fails
- **THEN** the story SHALL again have no `current-status.yaml`

#### Scenario: Restart with a rebuilt status
- **WHEN** a writable server starts with an authenticated pending resend and a rebuilt `current-status.yaml`
- **THEN** it SHALL restore the story from before the resend and accept further writes

#### Scenario: Unsafe entry at the status path
- **WHEN** a pending resend finds a link, a directory or a file with several hard links that it did not create at `current-status.yaml`
- **THEN** recovery SHALL fail without changing any story file or backup
