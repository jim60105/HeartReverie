# Proposal

## Why

Some code around the prompt template cannot run or has no caller:

- `assertNoEmptyMessages()` and the error `multi-message:empty-message`. The server drops empty messages, but two specs say that it refuses them.
- The branch of `buildVentoError()` that suggests a name for `Variable '…' is not defined`. The Vento engine has no such message; an undefined variable renders as empty text. Since the prompt preview reports misspelled variables, two requirements describe a suggestion that no user can see.
- `usePromptEditor().previewTemplate()`. The preview sends its own request.

Two left-over names are misleading: `status_data` is reserved for the core, although only an external plugin ever provided it, so no plugin can pass a value with this name to a prompt. And `.containerignore` excludes a file `serve.sh` in the root, which does not exist.

## What Changes

- This code is removed, together with the tests that call it directly.
- The specs describe what happens to empty messages: they are dropped, and a prompt without a user message is refused. This also applies to continuing a chapter without a user message, where a spec spoke of an empty user turn.
- `extraVariables` of a plugin action may contain `status_data`. As with every other plugin variable, the value of the action replaces the one of the plugin that provides it.
- The documentation and the skill `heartreverie-create-plugin` use `user_input` as the example of a reserved name.

The changed sentence in `docs/plugin-dev/action-buttons.md` (Traditional Chinese) is human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vento-message-tag`, `continue-last-chapter`, `prompt-editor-message-cards`: empty messages.
- `vento-prompt-template`, `writer-backend`: the requirements about suggestions for undefined variables are removed.
- `backend-tests`: `findClosestMatch()` no longer exists.
- `plugin-action-buttons`: reserved names; empty messages.

## Impact

`writer/lib/errors.ts`, `template.ts`, `vento-message-tag.ts`, `story-prompt-builder.ts`, `writer/routes/plugin-actions-shared.ts`, `reader-src/src/composables/usePromptEditor.ts`, `reader-src/src/types/index.ts`, `.containerignore`, one page of the documentation, two files of the skill and ten test files. Requests and responses stay the same, except that `status_data` is accepted.

## Batch:

- depends-on: none

`show-template-errors-in-chat` edits other lines of `reader-src/src/types/index.ts`, and `report-settings-load-failures` another part of `SKILL.md`. `quiet-template-lint` imports `levenshtein` from `errors.ts`; this function stays. The effects are too small for the changelog.
