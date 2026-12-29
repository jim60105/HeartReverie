# vento-message-tag

## MODIFIED Requirements

### Requirement: At least one user-role message required

After assembly, the server SHALL drop every message whose `content` is empty or whitespace. The remaining `ChatMessage[]` MUST contain at least one `role: "user"` message; otherwise the server SHALL surface a `multi-message:no-user-message` Vento error and SHALL NOT call the upstream LLM API. The user message need not be last; templates ending with an `assistant` priming turn are out of scope for v1, and authors SHOULD normally place the live user turn last in `system.md`.

#### Scenario: No user message in result
- **WHEN** the assembled `ChatMessage[]` of a chat, continue, `preview-prompt` or plugin action request contains only `system` and/or `assistant` messages
- **THEN** the server SHALL return a 422 RFC 9457 Problem Details error with `type` derived from `multi-message:no-user-message` and SHALL NOT issue an upstream `fetch` to the LLM API

#### Scenario: Empty result
- **WHEN** the assembled `ChatMessage[]` is empty (e.g. template renders only whitespace and emits no `{{ message }}` blocks)
- **THEN** the server SHALL surface the same `multi-message:no-user-message` error

#### Scenario: Empty or whitespace-only message content
- **WHEN** the assembled `ChatMessage[]` contains a message whose `content.trim().length === 0` (e.g. `{{ message "user" }}{{ /message }}` or `{{ message "assistant" }}   {{ /message }}`)
- **THEN** the server SHALL leave this message out and keep the others
- **AND** it SHALL return the error `multi-message:no-user-message` when no `user` message with content remains

#### Scenario: No user message in the template preview
- **WHEN** a request to `POST /api/templates/preview` renders a system template and no `user` message with content remains
- **THEN** the server SHALL answer with status 200 and report the error `multi-message:no-user-message` in the `message` of `ventoError`

### Requirement: Parse-time multi-message errors map to vento.message-* lint diagnostics

The lint pipeline SHALL translate parse-time `SourceError` instances tagged with `multi-message:nested` and `multi-message:invalid-role` into lint diagnostics with rule IDs `vento.message-nested` and `vento.message-invalid-role` respectively. The runtime-only error `multi-message:no-user-message` SHALL NOT be surfaced by the lint endpoint; it appears only when the preview endpoint actually renders the template.

#### Scenario: Nested message blocks become vento.message-nested

- **WHEN** the lint pipeline parses a source containing nested `{{ message }}` blocks
- **THEN** the response `diagnostics[]` contains a diagnostic with `ruleId === "vento.message-nested"`

#### Scenario: Invalid role becomes vento.message-invalid-role

- **WHEN** the lint pipeline parses a source containing `{{ message "bogus" }}...{{ /message }}`
- **THEN** the response `diagnostics[]` contains a diagnostic with `ruleId === "vento.message-invalid-role"`

#### Scenario: Runtime-only errors do not appear at lint time

- **WHEN** the lint pipeline parses a source that has no `{{ message "user" }}` block
- **THEN** the response `diagnostics[]` does NOT contain a `vento.no-user-message` diagnostic
- **AND** the diagnostic only appears on `POST /api/templates/preview` actual render
