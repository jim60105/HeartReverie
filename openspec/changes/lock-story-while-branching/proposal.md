# Proposal

## Why

`POST /api/stories/:series/:name/branch` is the only route that works with the chapters of a story without looking at the generation lock. During a generation it copies a half-written chapter into the new story, and during a resend it can miss the last chapter. The spec allowed this, because branching only reads the source story.

## What Changes

- Branching during a generation in the source story answers 409, like editing and rewinding. The reader already shows the reason.
- The copy holds the lock. A generation that starts in the source story while the copy runs is refused, like a second generation. So are changes to its chapters and a second branch.
- The spec of the chapter routes names the function that the route for deleting the last chapter really uses, `tryMarkGenerationActive`. This is a correction of the text; the code already works that way.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chapter-editing`: protection of the chapters during a generation, now with branching; deletion of the last chapter.

## Impact

`writer/routes/branch.ts`, `tests/writer/routes/branch_test.ts`, `tests/writer/routes/branch_coverage_test.ts`, `CHANGELOG.md`.

## Batch:

- depends-on: none

No other change of the batch edits these files. Every change of the batch except `keep-tests-out-of-playground` adds an entry to `CHANGELOG.md`; keep both sides when they conflict.
