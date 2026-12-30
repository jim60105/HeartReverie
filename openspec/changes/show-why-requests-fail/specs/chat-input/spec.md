# Spec delta: chat-input

## ADDED Requirements

### Requirement: Reason of a failed chat request

When the server refuses or ends a send, resend or continue request with an error, `useChatApi()` SHALL set `errorMessage` to the message of that request, followed by `：` and the `detail` that the server has sent. Without a `detail`, and when `templateError` is set, `errorMessage` SHALL contain only the message. `ChatInput.vue` SHALL show it.

#### Scenario: Error over WebSocket
- **WHEN** a `chat:error` with the `detail` "the reason" answers a send, resend or continue request
- **THEN** `errorMessage` SHALL end with `：the reason`

#### Scenario: Error over the HTTP fallback
- **WHEN** the response to such a request has an error status and a JSON body with the `detail` "the reason"
- **THEN** `errorMessage` SHALL end with `：the reason`

#### Scenario: No reason
- **WHEN** the answer has no `detail`, or its body is not JSON
- **THEN** `errorMessage` SHALL contain only the message of the request

## MODIFIED Requirements

### Requirement: continueLastChapter result handling

On success (`chat:done` or HTTP 200) `continueLastChapter` SHALL call `useUsage().pushRecord(usage)` with the returned record, or `useUsage().load(series, story)` when the response omits `usage`, and resolve `true`. On error it SHALL set `errorMessage` as the requirement "Reason of a failed chat request" says, dispatch a `notification` frontend hook shaped like the send path, and resolve `false`; on abort it SHALL resolve `false` without setting `errorMessage`.

#### Scenario: Error surfaces generic message

- **GIVEN** a continue request that fails with `chat:error` (or HTTP 502)
- **WHEN** the failure arrives
- **THEN** `errorMessage.value` SHALL start with a generic Traditional-Chinese message, e.g. `"續寫失敗"`, followed by the reason that the server has sent; the function SHALL resolve `false`; AND `isLoading.value` SHALL be `false`
- **AND** the handler SHALL dispatch `frontendHooks.dispatch("notification", { event: "chat:error", … })` with the same shape as the send path

#### Scenario: Abort resolves false without error message

- **GIVEN** an in-flight continue request
- **WHEN** `chat:aborted` arrives (or HTTP 499 / `AbortError` is thrown)
- **THEN** `continueLastChapter` SHALL resolve `false` and SHALL NOT set `errorMessage`

### Requirement: Reason of a template error

When sending, resending or continuing fails because the prompt template cannot be rendered, `useChatApi()` SHALL provide the server's description of the error in the ref `templateError`, and `ChatInput.vue` SHALL show it in a `VentoErrorCard` below the generic message. The ref SHALL be `null` for every other failure and as soon as a new request starts.

#### Scenario: Failure over WebSocket
- **WHEN** a `chat:error` for a send, resend or continue request carries a `ventoError` with a `message`
- **THEN** `templateError` SHALL contain its `message`, `source`, `line`, `suggestion` and `expressions`, as far as they are present
- **AND** `errorMessage` SHALL contain only the generic message, because the card shows the reason

#### Scenario: Failure over the HTTP fallback
- **WHEN** the response to a send, resend or continue request has the status 422 and its body has the type `vento-error` or a type that starts with `multi-message:`
- **THEN** `templateError` SHALL contain the same fields, taken from the body

#### Scenario: Other failures
- **WHEN** the request fails for another reason, for example with another `type` in a 422 body or a body that is not JSON
- **THEN** `templateError` SHALL be `null`

#### Scenario: New request
- **WHEN** the user starts another chat request or a plugin action after a template error
- **THEN** the card SHALL disappear
