# Vento Message Tag

## Purpose

Defines the custom Vento `{{ message }}` block tag that allows `system.md` templates to emit one or more role-tagged chat messages (`system` / `user` / `assistant`) which the server assembles into the full upstream `messages` array. This capability covers tag registration, role validation, nested-tag rejection, post-render assembly via per-render sentinels, the at-least-one-user-message rule, per-render nonce isolation, the SSTI whitelist additions for user-supplied templates, and plugin-fragment compatibility.

## Requirements

### Requirement: `{{ message }}` custom Vento tag

The server SHALL register a Vento plugin on the shared `Environment` via `ventoEnv.use(...)` that introduces the block tag pair `{{ message <role-expression> }} … {{ /message }}`, whose opening tag takes a double-quoted role literal or a bare identifier resolving to `system`, `user`, or `assistant`. The body SHALL compile like any block body, but the tag SHALL push `{ role, content }` onto `__messageState.messages` in the `runString` data context instead of emitting it as text.

#### Scenario: Tag with string-literal role
- **WHEN** a template contains `{{ message "user" }}{{ user_input }}{{ /message }}` and `user_input` is `"hello"`
- **THEN** after rendering the side-channel buffer SHALL contain `[{ role: "user", content: "hello" }]`
- **AND** the rendered output stream SHALL contain a sentinel `\u0000MSG_<nonce>_0\u0000` at the position the tag occupied
- **AND** the opening tag MAY take either a double-quoted role literal or a bare identifier
- **AND** the pushed object SHALL be `{ role: <validated-role>, content: <rendered-inner-content> }`

#### Scenario: Tag with identifier role
- **WHEN** a template contains `{{ message dynamic_role }}body{{ /message }}` and the data context has `dynamic_role: "assistant"`
- **THEN** the side-channel buffer SHALL contain `[{ role: "assistant", content: "body" }]`

#### Scenario: Variable interpolation inside body
- **WHEN** a template contains `{{ message "system" }}Persona: {{ persona_name }}{{ /message }}` and `persona_name` is `"Aria"`
- **THEN** the captured message content SHALL be `"Persona: Aria"`

#### Scenario: Control flow inside body
- **WHEN** a template contains `{{ message "user" }}{{ if isFirstRound }}first{{ else }}again{{ /if }}{{ /message }}` and `isFirstRound` is `true`
- **THEN** the captured message content SHALL be `"first"`

#### Scenario: For-loop emitting multiple messages
- **WHEN** a template contains `{{ for ex of examples }}{{ message "user" }}{{ ex.q }}{{ /message }}{{ message "assistant" }}{{ ex.a }}{{ /message }}{{ /for }}` and `examples` has two entries
- **THEN** the side-channel buffer SHALL contain four messages in iteration order, alternating `user` / `assistant`

#### Scenario: Body supports full Vento features

- **WHEN** the tag body uses variable interpolation, `{{ if }}`, `{{ for }}`, pipe filters, plugin-injected fragments, or lore variables
- **THEN** each SHALL render inside the message body exactly as in any other block body

#### Scenario: Sentinel records nonce and buffer index

- **WHEN** the tag renders a message
- **THEN** the sentinel SHALL be `\u0000MSG_<nonce>_<index>\u0000`, where `<nonce>` is a UUID generated once per render and propagated via `__messageState.nonce`, and `<index>` is the zero-based position of the message in the side-channel array at insertion time

### Requirement: Role validation

The tag SHALL validate roles against the allow-list `{"system", "user", "assistant"}`. String-literal roles SHALL be validated at COMPILE time in the tag handler, where an invalid literal throws a Vento `SourceError` carrying `multi-message:invalid-role` and the tag's source position. Identifier roles SHALL be validated at RUNTIME in the emitted JS, where an out-of-allow-list value throws the same error out of `runString` into `renderSystemPrompt()`'s try/catch.

#### Scenario: Invalid string-literal role
- **WHEN** a template contains `{{ message "sytsem" }}body{{ /message }}` (typo)
- **THEN** template compilation SHALL fail with a `multi-message:invalid-role` `SourceError` referencing the offending tag's source position; no rendering attempt SHALL occur and no JS SHALL be emitted for the invalid literal
- **AND** the failure SHALL be raised by `env.compileTokens` / the tag's compile function

#### Scenario: Invalid identifier-resolved role
- **WHEN** the role identifier resolves at runtime to a value not in the allow-list (e.g. `null`, `""`, `"tool"`)
- **THEN** rendering SHALL fail with the same `multi-message:invalid-role` error and the offending value SHALL appear in the error detail

### Requirement: Nested `{{ message }}` rejection

The tag handler SHALL reject nested `message` blocks at COMPILE time by scanning the body token slice between the opener and its matching `/message` before invoking `compileTokens`. Another `message` opener before the closer SHALL throw a Vento `SourceError` carrying `multi-message:nested` and the inner opener's source position. Compile-time detection SHALL reject nesting even inside `{{ if }}` branches that never execute.

#### Scenario: Nested tags rejected
- **WHEN** a template contains `{{ message "system" }}outer{{ message "user" }}inner{{ /message }}{{ /message }}`
- **THEN** template compilation SHALL fail with a `multi-message:nested` `SourceError` referencing the inner tag's source position

#### Scenario: Nested tags inside an inactive branch still rejected
- **WHEN** a template contains `{{ message "system" }}outer{{ if false }}{{ message "user" }}inner{{ /message }}{{ /if }}{{ /message }}`
- **THEN** template compilation SHALL still fail with `multi-message:nested` (compile-time scanning does not respect runtime branch evaluation)

### Requirement: Post-render assembly into `ChatMessage[]`

After `runString()` resolves, `splitRenderedMessages()` SHALL split the rendered string on `/\u0000MSG_<nonce>_(\d+)\u0000/g` in source order and replace each sentinel with the buffer's `{role, content}` at its captured index. Non-empty intervening text SHALL become a trimmed `system` message, adjacent `system` runs SHALL be coalesced with a single `"\n"` join, whitespace-only segments SHALL be discarded, and out-of-bounds or duplicate indices SHALL throw `multi-message:assembly-corrupt`.

#### Scenario: Top-level text becomes leading system message
- **WHEN** a template renders to `"persona block\n<sentinel>"` where the sentinel resolves to a `user`-role message `"hi"`
- **THEN** `splitRenderedMessages()` SHALL return `[{role: "system", content: "persona block"}, {role: "user", content: "hi"}]`
- **AND** each non-empty intervening text segment SHALL be represented as `{role: "system", content: <segment-trimmed>}`

#### Scenario: Multiple top-level segments coalesced
- **WHEN** a template emits text-A, then a `user` message, then text-B, then text-C, then an `assistant` message, then text-D
- **THEN** the assembled array SHALL be `[{system: "text-A"}, {user: ...}, {system: "text-B\ntext-C"}, {assistant: ...}, {system: "text-D"}]`

#### Scenario: Adjacent system messages coalesced
- **WHEN** a template emits a top-level text segment immediately followed by `{{ message "system" }}explicit{{ /message }}` with no other markup between them
- **THEN** the resulting array SHALL contain a single `system` message whose content is the joined concatenation, NOT two separate system messages

#### Scenario: Adjacent same-role non-system messages preserved
- **WHEN** a template emits `{{ message "user" }}A{{ /message }}{{ message "user" }}B{{ /message }}`
- **THEN** the resulting array SHALL contain two distinct `user` messages, in order

#### Scenario: Whitespace-only segments dropped
- **WHEN** the only top-level text between two `{{ message }}` blocks is whitespace (newlines / spaces)
- **THEN** that segment SHALL NOT produce a system message

#### Scenario: Sentinel-at-start, sentinel-at-end, adjacent sentinels, no sentinels
- **WHEN** the rendered string is exactly a sentinel with no surrounding text, OR begins/ends with a sentinel, OR contains two adjacent sentinels with no text between, OR contains no sentinels at all
- **THEN** `splitRenderedMessages()` SHALL produce the corresponding correct sequence (no spurious empty system messages, no missing buffer entries, and a single system message when the rendered string is non-whitespace text with no sentinels)

#### Scenario: Corrupted sentinel index rejected
- **WHEN** the rendered string contains a sentinel whose captured numeric index does not correspond to an entry in the side-channel buffer (e.g. forged or out-of-range)
- **THEN** `splitRenderedMessages()` SHALL throw `multi-message:assembly-corrupt` rather than producing a partial or mis-indexed `ChatMessage[]`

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

### Requirement: Per-render nonce isolation

The render pipeline SHALL generate a fresh nonce via `crypto.randomUUID()` per `renderSystemPrompt()` call and store it with the side-channel buffer as a per-render `__messageState: { nonce: string; messages: ChatMessage[] }` object, never a shared module-level singleton. The `__` prefix is reserved for internal side-channel state, and `validateTemplate()` SHALL reject any expression whose identifier token begins with `__`, preventing user templates from reading the nonce or forging sentinels.

#### Scenario: Concurrent renders are isolated
- **WHEN** two `renderSystemPrompt()` calls execute concurrently with overlapping content
- **THEN** each call SHALL receive its own nonce and its own `messages` buffer, and the assembled `ChatMessage[]` for each SHALL contain only its own messages
- **AND** sentinels from one render SHALL NOT be interpreted by another render's `splitRenderedMessages()` call

#### Scenario: User content containing the sentinel pattern
- **WHEN** a user input or chapter contains a literal NUL byte followed by `MSG_` followed by digits and another NUL byte (i.e. an arbitrary collision attempt)
- **THEN** because the literal text uses a different (or no) UUID than the per-render nonce, the assembler SHALL NOT match it as a sentinel and SHALL preserve it inside the corresponding system message content

#### Scenario: Internal side-channel identifiers are unreachable

- **WHEN** a user-supplied template references an identifier beginning with `__` as a bare identifier, pipe chain, `if`/`for`/`message` operand, or index access
- **THEN** `validateTemplate()` SHALL reject the expression

### Requirement: SSTI whitelist for user-supplied templates

The `validateTemplate()` SSTI whitelist SHALL accept the opener with a literal role, the opener with an identifier as the role, and the closer, as listed below. It SHALL NOT permit any other expression in the role slot: no pipes, no function calls, no property access, and no name that the requirement "Names in template tags" of `vento-prompt-template` refuses. Templates that use any other shape for `message` SHALL be rejected with an `Unsafe template expression` error.

#### Scenario: Whitelisted message tag expressions

- **WHEN** the whitelist is inspected
- **THEN** it SHALL accept `^message\s+"(system|user|assistant)"$` for a string-literal role opener, `^message\s+[a-zA-Z_]\w*$` for a bare identifier role opener whose name can be a variable, and `^/message$` for the closing tag

#### Scenario: Literal-role opening tag accepted
- **WHEN** a user-uploaded template contains `{{ message "user" }}…{{ /message }}`
- **THEN** `validateTemplate()` SHALL return an empty error array

#### Scenario: Identifier-role opening tag accepted
- **WHEN** a user-uploaded template contains `{{ message dynamic_role }}…{{ /message }}`
- **THEN** `validateTemplate()` SHALL return an empty error array

#### Scenario: Disallowed role expression rejected
- **WHEN** a user-uploaded template contains `{{ message foo() }}…{{ /message }}`, `{{ message obj.role }}…{{ /message }}` or `{{ message process }}…{{ /message }}`
- **THEN** `validateTemplate()` SHALL return a non-empty error array including an `Unsafe template expression` entry for the opening tag

### Requirement: Plugin compatibility

The `{{ message }}` tag SHALL compose with the existing plugin contract without changing plugin manifest schemas or hook signatures. The `plugin_fragments` array SHALL hold the bodies of the prompt fragments without a `variable`, wrappable in `{{ message }}` blocks inside `system.md`. Vento SHALL render `{{ fragment }}` interpolation as plain text (`output += fragment`) without re-parsing the fragment as Vento source, and no new plugin lifecycle hook SHALL be introduced.

#### Scenario: Plugin fragment wrapped by template
- **WHEN** the template wraps the `plugin_fragments` for-loop in `{{ message "system" }}…{{ /message }}` and a plugin contributes a plain-text fragment
- **THEN** the assembled output SHALL include the fragment inside a `system` message produced by the wrapping tag

#### Scenario: Fragment-embedded message tag is rendered literally
- **WHEN** a plugin declares a prompt fragment without a `variable` whose file contains `"{{ message \"user\" }}few-shot question{{ /message }}"` and the template renders it as `{{ fragment }}`
- **THEN** the rendered output SHALL contain the literal characters `{{ message "user" }}…{{ /message }}` (NOT a `user` chat message); the `messages` assembly SHALL NOT include a `user` entry derived from the fragment
- **AND** plugins requiring richer injection SHALL use the existing dynamic-variables mechanism instead
- **AND** a plugin author CANNOT emit a discrete `{{ message }}` block by including the tag characters inside its fragment body, because those characters render literally

### Requirement: Parse-time multi-message errors map to vento.message-* lint diagnostics

The lint pipeline SHALL translate parse-time `SourceError` instances tagged with `multi-message:nested` and `multi-message:invalid-role` into lint diagnostics with rule IDs `vento.message-nested` and `vento.message-invalid-role` respectively. The runtime-only error `multi-message:no-user-message` SHALL NOT be surfaced by the lint endpoint; it appears only when the preview endpoint actually renders the template.

#### Scenario: Nested message blocks become vento.message-nested

- **WHEN** the lint pipeline compiles a source that passes the check and contains nested `{{ message }}` blocks
- **THEN** the response `diagnostics[]` contains a diagnostic with `ruleId === "vento.message-nested"`

#### Scenario: Invalid role becomes vento.message-invalid-role

- **WHEN** the lint pipeline compiles a source containing `{{ message }}...{{ /message }}`, which passes the check but has no role
- **THEN** the response `diagnostics[]` contains a diagnostic with `ruleId === "vento.message-invalid-role"`

#### Scenario: Literal role outside the list is refused by the check

- **WHEN** the lint pipeline receives a source containing `{{ message "bogus" }}...{{ /message }}`
- **THEN** the response `diagnostics[]` contains a diagnostic with `ruleId === "vento.unsafe-expression"`, whose message names the role and the allowed roles

#### Scenario: Runtime-only errors do not appear at lint time

- **WHEN** the lint pipeline compiles a source that has no `{{ message "user" }}` block
- **THEN** the response `diagnostics[]` does NOT contain a `vento.no-user-message` diagnostic
- **AND** the diagnostic only appears on `POST /api/templates/preview` actual render
