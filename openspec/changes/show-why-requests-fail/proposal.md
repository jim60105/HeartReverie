# Proposal

## Why

When a resend fails or the content filter of the provider cuts it off, the reader shows only 「重送失敗」, although the server sends the reason. Sending and continuing do the same, except for template errors. In the prompt editor, a failed save is even less visible: it appears only in the console of the browser, so the user believes that the template is saved.

## What Changes

- After a failed send, resend or continue request, the reason from the server follows the message, for example 「重送失敗：The content filter of the AI service cut off the answer」. A template error still shows its card and no second reason.
- The message stands on a line of its own above the buttons, because the answer of a provider can be long. A very long one scrolls.
- The prompt editor shows a banner when saving fails, with the reason and the refused expressions, and says that the edits are still there.
- Resetting the template to the default shows the same banner when it fails. Until now the reader ignored the error, loaded the old template again and dropped the edits.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-input`: reason of a failed chat request; result of continuing; template errors.
- `websocket-chat-streaming`: error texts of the chat requests.
- `prompt-editor`: failed save and reset.

## Impact

`reader-src/src/composables/useChatApi.ts` and `usePromptEditor.ts`, `reader-src/src/components/ChatInput.vue` and `PromptEditor.vue`, their tests, `CHANGELOG.md`. The server does not change. Wording, position and colours of the messages are reviewed by a person; see "Human review" in `design.md`.

## Batch:

- depends-on: none

`refuse-writes-in-reader-only-mode` depends on this change, because the messages about refused operations reach the user through it. Every change of the batch except `keep-tests-out-of-playground` adds an entry to `CHANGELOG.md`; keep both sides when they conflict.
