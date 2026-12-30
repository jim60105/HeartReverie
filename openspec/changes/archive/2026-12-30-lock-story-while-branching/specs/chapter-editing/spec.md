# Spec delta: chapter-editing

## ADDED Requirements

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

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Protect chapter mutations from racing an active generation

**Reason**: One of its scenarios says that branching ignores the generation lock. The requirement "Protect chapters from racing an active generation" takes its place, with every other scenario unchanged.

**Migration**: None.
