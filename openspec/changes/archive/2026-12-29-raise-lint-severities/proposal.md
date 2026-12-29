# Proposal

## Why

`deno lint` failed on every finding. Biome's recommended rules report many of the same problems, such as an explicit `any` or a `let` that never changes, only as warnings or notes, so CI has passed them since the switch.

## What Changes

- `biome.json` gives severity `error` to every rule whose counterpart in `deno lint` failed the command and that Biome reports more mildly or not at all. No other rule is added.
- The 11 present findings of these rules are fixed: ten calls of `hasOwnProperty` and one unused counter.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `code-style-tooling`: the lint configuration names the rules that must fail the command.

## Impact

`biome.json`, `writer/lib/story-config.ts`, two frontend helpers, the frontend module of `reading-progress`, and one test file. Behaviour does not change. The plugin repository gets the same rule list in a change of its own.

## Batch:

- depends-on: fix-foreign-file-and-directory-errors

Both changes edit `writer/lib/story-config.ts`. After this change, code that other branches of the batch add must pass the stricter rules; the code in their designs does.
