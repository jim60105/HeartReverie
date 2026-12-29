## MODIFIED Requirements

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
