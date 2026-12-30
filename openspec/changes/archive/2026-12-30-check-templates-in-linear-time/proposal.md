# Proposal

## Why

`validateTemplate()` finds the tags of a template with the pattern `/\{\{([\s\S]*?)\}\}/g`. For every `{{` without a `}}` after it, the pattern reads the rest of the text again. 40,000 open tags in 240 KB take 1.6 seconds, 80,000 take 6.4 seconds, and the server answers nothing else in that time. The check runs for templates, plugin fragments and lore passages that a request may contain.

## What Changes

- The check searches for the next `{{` and the next `}}` and stops when there is no `}}` left. It reads the text once.
- The accepted and the refused templates, the messages and the positions stay the same.
- Tests compare the new search with the old pattern, and what the check sees with what Vento compiles.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vento-prompt-template`: the template check sees every tag and reads the text once.

## Impact

`writer/lib/template.ts`, `tests/writer/lib/template_tags_test.ts` (new), `CHANGELOG.md`.

## Batch:

- depends-on: none

No other change of the batch edits `writer/lib/template.ts`. Every change of the batch except `keep-tests-out-of-playground` adds an entry to `CHANGELOG.md`; keep both sides when they conflict.
