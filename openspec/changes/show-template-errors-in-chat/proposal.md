# Proposal

## Why

When the prompt template cannot be rendered, the chat shows only 「發送失敗」, 「重送失敗」 or 「續寫失敗」. The server already sends the reason, as `ventoError` in the WebSocket message `chat:error` and as the body of the HTTP response 422, but the reader ignores both. The user has to open the server log or the template editor to learn which line is wrong.

## What Changes

- `useChatApi()` reads the reason and provides it in the new ref `templateError`, for sending, resending and continuing, over WebSocket and over the HTTP fallback.
- `ChatInput.vue` shows it in the existing `VentoErrorCard`, below the generic message.
- `VentoErrorCard` also lists `expressions`, the tags that the allow-list rejects. Without them the message "Template contains unsafe expressions" does not say what to change.

No new text of the user interface is needed. The server does not change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-input`: the reason of a template error; the example of the message for a failed continue now matches the code.
- `vento-error-handling`: the property `expressions`; the card has global styles, not scoped ones.
- `vue-component-architecture`: the fields of `VentoErrorCardProps`.

## Impact

`reader-src/src/composables/useChatApi.ts`, `components/ChatInput.vue`, `components/VentoErrorCard.vue`, `styles/base.css`, `types/index.ts` and three test files. `docs/author/prompt-template.md` named the Prompt Editor as the place that shows the card; it now names the chat. Other failures look as before.

## Batch:

- depends-on: none

`remove-unused-template-code` also edits `reader-src/src/types/index.ts`, in another place. The changelog entry is part of `pass-only-container-paths`.
