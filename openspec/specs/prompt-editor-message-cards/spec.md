# Prompt Editor Message Cards

## Purpose

Defines the structured "cards" UI for the Prompt Editor — a per-message visual editor that parses the `system.md` Vento source into one card per `{{ message "<role>" }}…{{ /message }}` block, lets the user edit each card's role and body independently, and serialises back to a canonical Vento source on save. This capability covers the `MessageCard` data type, the parser, the serialiser, the per-card SFC, the card-list manipulation helpers, the per-card delete-confirmation flow, and the pre-save validity guard that mirrors the backend's `multi-message:no-user-message` / `multi-message:empty-message` rules.
## Requirements
### Requirement: Message card model

The frontend SHALL define a `MessageCard` type in `reader-src/src/types/index.ts` with a frontend-only `id`, a `role` constrained at the type level to the same allow-list as the `{{ message }}` Vento tag, and the raw Vento `body`. `id` SHALL be generated client-side via `crypto.randomUUID()` when a card is created, either by the parser or by `addCard()`, and SHALL NOT be written to disk by `serializeMessageCards()`.

#### Scenario: Card type declared

- **WHEN** `reader-src/src/types/index.ts` is inspected
- **THEN** it SHALL export a `MessageCard` type with exactly the fields `id` (string), `role` (the union `"system" | "user" | "assistant"`), and `body` (string)
- **AND** the shape SHALL be `{ id: string; role: "system" | "user" | "assistant"; body: string }`, where `id` is a frontend-only stable key for `v-for` never persisted and `body` is the raw Vento source between `{{ message }}` and `{{ /message }}`

#### Scenario: Card id is a UUID assigned at creation

- **WHEN** the parser produces a card from a `{{ message }}` block, OR `addCard()` appends a new card
- **THEN** the resulting card's `id` SHALL be a freshly generated UUID via `crypto.randomUUID()` and SHALL be unique within the current `cards` array

### Requirement: Template parser

The frontend SHALL provide a pure, conservative scanner `parseSystemTemplate(source)` in `reader-src/src/lib/template-parser.ts` returning `{ cards, parseError, topLevelContentDropped }`. It SHALL recognise top-level `{{ message "<role>" }}` / `{{ /message }}` pairs only, capturing the double-quoted allow-listed role. Unsupported constructs SHALL fail fast with a zh-TW `parseError`, and top-level text is lossy-normalised into a leading `system` card or dropped and flagged.

#### Scenario: Parser is a minimal lexer, not a Vento interpreter

- **GIVEN** a template source
- **WHEN** `parseSystemTemplate()` walks it
- **THEN** it SHALL track states for outside any expression, inside a `{{` … `}}` expression, inside a `{{# … #}}` comment, and inside a single- or double-quoted string literal within an expression, recognising `{{ message "<role>" }}` openers and `{{ /message }}` closers only at the top level
- **AND** the tracked message tokens SHALL be limited to that `opener/closer` pair, so any other construct stays plain body text or fails fast as below
- **AND** it SHALL NOT interpret arbitrary JavaScript; a `{{> …` JS-expression opener, an `{{ echo }}` raw block, or an identifier-role opener such as `{{ message dynamic_role }}` SHALL cause a fast parse error that the editor surfaces as raw-text fallback

#### Scenario: Canonical delimiter, line-ending and trim-marker rules

- **WHEN** a balanced top-level message pair is parsed
- **THEN** the parser SHALL strip exactly one leading `\n` or `\r\n` after the opener's `}}` and exactly one trailing `\n` or `\r\n` before the closer's `{{`, capturing all other content verbatim in `card.body` with its internal LF/CRLF line endings preserved byte-for-byte
- **AND** trim markers (`{{- message "..." -}}` and `{{- /message -}}`) SHALL be accepted as ordinary openers/closers without being re-emitted by the serialiser

#### Scenario: Error results enumerate every rejected construct

- **WHEN** the parser fails
- **THEN** it SHALL return `{ cards: null, parseError: <zh-TW reason>, topLevelContentDropped: false }` for an unbalanced pair, a role outside `{ "system", "user", "assistant" }`, a nested `{{ message }}` opener, unrecoverable malformed opener syntax, an identifier-role opener ("動態角色訊息標籤需使用純文字模式編輯"), a `{{> …` escape ("偵測到 JavaScript 表達式（{{> ...}}），需使用純文字模式編輯"), or an `{{ echo }}` block ("偵測到 echo 區塊，需使用純文字模式編輯")
- **AND** an empty or whitespace-only source SHALL instead return `cards: []` with `parseError: null` and `topLevelContentDropped: false`, while a source with no message blocks but non-whitespace content becomes a single leading `system` card with `topLevelContentDropped: false`
- **AND** the `empty/whitespace` case SHALL be distinguished from a no-message non-whitespace source, and any successful parse that discards top-level text SHALL report `topLevelContentDropped = true`
- **AND** when the parser succeeds with `cards: []`, the editor SHALL render an empty placeholder card per the Editor UI requirement

#### Scenario: Round-trip stability for canonical templates

- **WHEN** `parseSystemTemplate()` is run on the output of `serializeMessageCards(cards)` for any `cards: MessageCard[]` whose roles are in the allow-list and whose bodies contain no `{{ message }}` substrings outside Vento strings/comments and no JS-escape / echo / identifier-role constructs
- **THEN** the parser SHALL produce a `cards` array equal to the input modulo `id` regeneration

#### Scenario: Parser ignores `{{ message }}` inside string literals

- **WHEN** the source contains `{{ "{{ message \"user\" }}" }}` as a Vento string literal
- **THEN** the parser SHALL NOT treat it as an opener; the surrounding template SHALL parse normally

#### Scenario: Parser ignores `{{ message }}` inside Vento comments

- **WHEN** the source contains `{{# {{ message "user" }} should-not-match #}}`
- **THEN** the parser SHALL NOT treat the inner text as an opener

#### Scenario: Parser rejects unbalanced openers

- **WHEN** the source contains `{{ message "user" }}` with no matching `{{ /message }}`
- **THEN** the parser SHALL return `{ cards: null, parseError: <zh-TW reason mentioning unbalanced tags>, topLevelContentDropped: false }`

#### Scenario: Parser rejects unknown roles

- **WHEN** the source contains `{{ message "tool" }}…{{ /message }}`
- **THEN** the parser SHALL return `{ cards: null, parseError: <zh-TW reason naming the rejected role>, topLevelContentDropped: false }`

#### Scenario: Parser rejects nested message tags

- **WHEN** the source contains a `{{ message }}` opener nested inside another open `{{ message }}` block
- **THEN** the parser SHALL return `{ cards: null, parseError: <zh-TW reason mentioning nesting>, topLevelContentDropped: false }`

#### Scenario: Parser rejects identifier-role openers

- **WHEN** the source contains `{{ message dynamic_role }}…{{ /message }}` (an identifier rather than a string literal in the role position — valid per the `multi-message-prompt-template` spec but unrepresentable as a card)
- **THEN** the parser SHALL return `{ cards: null, parseError: "動態角色訊息標籤需使用純文字模式編輯", topLevelContentDropped: false }`

#### Scenario: Parser rejects JavaScript-expression escapes

- **WHEN** the source contains `{{> someJsExpression() }}` anywhere
- **THEN** the parser SHALL return `{ cards: null, parseError: "偵測到 JavaScript 表達式（{{> ...}}），需使用純文字模式編輯", topLevelContentDropped: false }`

#### Scenario: Parser rejects echo blocks

- **WHEN** the source contains `{{ echo }}…{{ /echo }}` anywhere (Vento's raw-block syntax that legally contains arbitrary `{{ message }}`-shaped text the simple scanner cannot disambiguate)
- **THEN** the parser SHALL return `{ cards: null, parseError: "偵測到 echo 區塊，需使用純文字模式編輯", topLevelContentDropped: false }`

#### Scenario: Parser accepts trim markers on message tags

- **WHEN** the source contains `{{- message "system" -}}body{{- /message -}}`
- **THEN** the parser SHALL produce one `system` card with body `"body"`; the trim markers are accepted and not preserved in the parsed card (the serialiser does not re-emit them)

#### Scenario: Parser strips serialiser-inserted boundary newlines

- **WHEN** the source contains `'{{ message "system" }}\nS\n{{ /message }}'`
- **THEN** the produced card SHALL have `body: "S"` (one leading and one trailing newline stripped per the canonical-delimiter model)
- **AND** exactly one `leading/trailing` newline pair SHALL be removed, leaving any additional newlines in the body untouched

#### Scenario: Parser preserves body line endings beyond the canonical boundary newlines

- **WHEN** the source contains `'{{ message "system" }}\n\n S \n\n{{ /message }}'`
- **THEN** the produced card SHALL have `body: "\n S \n"` (only one leading and one trailing newline stripped; the remaining newlines and spaces are preserved verbatim)

#### Scenario: Parser preserves CRLF in body content

- **WHEN** the source contains `'{{ message "system" }}\r\nline1\r\nline2\r\n{{ /message }}'`
- **THEN** the produced card SHALL have `body: "line1\r\nline2"` (one leading `\r\n` and one trailing `\r\n` stripped per the canonical-delimiter model; the inner `\r\n` between `line1` and `line2` is preserved)

#### Scenario: Parser coalesces leading top-level content into a system card

- **WHEN** the source begins with non-whitespace text (e.g. `"Hello\n{{ message \"user\" }}…{{ /message }}"`)
- **THEN** the parser SHALL produce a `system` card whose body is `"Hello"` as the first element of the returned `cards` array, followed by the parsed user card, AND `topLevelContentDropped` SHALL be `false`

#### Scenario: Parser drops trailing top-level content with the warning flag

- **WHEN** the source contains non-whitespace text AFTER a `{{ /message }}` closer (e.g. `"{{ message \"system\" }}…{{ /message }}\n\nleftover-text"`)
- **THEN** the parser SHALL discard the trailing text from the produced cards AND SHALL set `topLevelContentDropped` to `true`
- **AND** the warning SHALL be carried by the returned `topLevelContentDropped = true` flag

#### Scenario: Parser drops inter-block top-level content with the warning flag

- **WHEN** the source contains non-whitespace text BETWEEN two `{{ message }}` blocks (e.g. `"{{ message \"system\" }}…{{ /message }}\n\nbetween-text\n\n{{ message \"user\" }}…{{ /message }}"`)
- **THEN** the parser SHALL discard the inter-block text and produce two cards (system + user), AND `topLevelContentDropped` SHALL be `true`

#### Scenario: Parser maps a no-message non-whitespace source to a single system card

- **WHEN** the source contains non-whitespace top-level content AND no `{{ message }}` blocks at all (e.g. a legacy single-text template loaded after upgrade)
- **THEN** the parser SHALL return `{ cards: [{ id, role: "system", body: <trimmed source> }], parseError: null, topLevelContentDropped: false }`

#### Scenario: Empty source produces empty cards with no error

- **WHEN** the source is empty or whitespace-only
- **THEN** the parser SHALL return `{ cards: [], parseError: null, topLevelContentDropped: false }`

### Requirement: Template serialiser

The frontend SHALL provide a pure `serializeMessageCards(cards)` in `reader-src/src/lib/template-parser.ts` emitting one `{{ message "<role>" }}\n<body>\n{{ /message }}` block per card in array order, joined by a blank line and ending with a trailing newline. Bodies SHALL be written verbatim without escaping and roles always double-quoted; a role outside the allow-list SHALL throw a `RangeError` naming the offending index for the caller to surface inline.

#### Scenario: Serialiser emits canonical block format

- **WHEN** `serializeMessageCards([{id, role: "system", body: "S"}, {id, role: "user", body: "U"}])` is called
- **THEN** the returned string SHALL equal `'{{ message "system" }}\nS\n{{ /message }}\n\n{{ message "user" }}\nU\n{{ /message }}\n'` exactly (a single trailing newline)
- **AND** the signature SHALL be `serializeMessageCards(cards: MessageCard[]): string`, joining consecutive blocks with `"\n\n"`
- **AND** no wrapping prelude or coda SHALL be emitted, since the output represents the entire `system.md` content

#### Scenario: Serialiser preserves bodies verbatim

- **WHEN** a card body contains Vento expressions (e.g. `"Hello {{ user_input }} world"`) or arbitrary whitespace (`"\n\n  spaced  \n\n"`)
- **THEN** the serialised block SHALL include that body byte-for-byte between the opener-newline and the closer-newline

#### Scenario: Serialiser rejects invalid role

- **WHEN** any card's `role` is not in `{ "system", "user", "assistant" }`
- **THEN** the serialiser SHALL throw `RangeError` whose message identifies the offending card index

#### Scenario: Empty cards array serialises to empty string

- **WHEN** `serializeMessageCards([])` is called
- **THEN** the returned string SHALL be `""` (the empty string)

### Requirement: Message card component UI

The frontend SHALL provide a `PromptEditorMessageCard.vue`, rendered by `PromptEditor.vue` for each card in cards mode. Each card SHALL show a "傳送者" header with a `card.role` `<select>`, right-aligned up/down/delete actions, a shared `VentoCodeEditor.vue` body editor bound through `update:source`, and an "插入變數" helper invoking `insertAtCursor("{{ <name> }}")`. The component SHALL emit (or `defineModel`) role, body, move and delete events, leaving the `cards` array to the parent.

#### Scenario: Body editor wiring, catalog and lint request

- **WHEN** a card body editor mounts
- **THEN** it SHALL be the shared `VentoCodeEditor.vue` (the one used by `/settings/template-editor` and `/settings/lore`), never a `<textarea>`, exposing CodeMirror token highlighting and theme-tokenised gutter colours per the `template-editor` capability
- **AND** its variable catalog SHALL be computed for `kind: "prompt-message-body"` (`previous_context`, `user_input`, `isFirstRound`, `plugin_fragments`, and every plugin-fragment-declared variable), and lint SHALL be requested as `{ kind: "prompt-message-body", role: <card.role>, source: <card.body> }` so the backend wraps the body in `{{ message "<role>" }}` … `{{ /message }}` and reports `vento.message-nested`
- **AND** the `Mod-s` save shortcut SHALL be disabled for this mount, since the card relies on the existing autosave debounce

#### Scenario: Header select labels and insert-variable focus

- **WHEN** the card header renders
- **THEN** the "傳送者" `<select>` SHALL offer exactly `system | user | assistant` with zh-TW labels "系統" / "使用者" / "助理" and English values, bound via `v-model` to `card.role`, with the action buttons aligned right
- **AND** the role selector SHALL be presented as a `dropdown/button` control in the card header
- **AND** selecting a variable from the "插入變數" helper SHALL call `insertAtCursor("{{ <name> }}")`, keep focus on the editor, and place the caret immediately after the inserted text

#### Scenario: Card renders role select with three options

- **WHEN** a `PromptEditorMessageCard` renders for a card with `role: "user"`
- **THEN** the `<select>` SHALL contain exactly three `<option>` elements with values `"system"`, `"user"`, `"assistant"` and zh-TW labels, and the `<select>`'s value SHALL be `"user"`

#### Scenario: Editing role updates the card

- **WHEN** the user changes the `<select>` from `"user"` to `"assistant"`
- **THEN** the bound `card.role` SHALL update to `"assistant"` and the parent `cards` array SHALL reflect the change

#### Scenario: Editing body updates the card

- **WHEN** the user types text into the `VentoCodeEditor` mounted as the card body
- **THEN** the editor SHALL emit `update:source` and the bound `card.body` SHALL update accordingly

#### Scenario: Body editor surfaces vento.unknown-variable warnings

- **GIVEN** the variable catalog for `kind: "prompt-message-body"` does NOT include `nonsense_var`
- **WHEN** the user types `{{ nonsense_var }}` into the card body editor
- **THEN** the editor SHALL surface a CodeMirror lint diagnostic marking `nonsense_var` with the `vento.unknown-variable` rule

#### Scenario: Body editor catches nested message tags

- **WHEN** the user types `{{ message "user" }}foo{{ /message }}` into a system-role card body
- **THEN** the backend SHALL wrap the body in `{{ message "system" }}` … `{{ /message }}` and parse the combined source
- **AND** the editor SHALL surface a `vento.message-nested` diagnostic at the offset of the user-typed `{{ message }}` token (not at the synthetic wrapper)

#### Scenario: Catalog is fetched once per page, not per card

- **GIVEN** the prompt editor renders five `PromptEditorMessageCard` instances
- **WHEN** the page mounts
- **THEN** at most one `GET /api/templates/variables?kind=prompt-message-body` request SHALL be issued for the catalog
- **AND** every card SHALL receive the same `variables` prop reference

#### Scenario: Lint defers until first user edit or focus

- **WHEN** a fresh `PromptEditorMessageCard` mounts with non-empty `card.body`
- **THEN** no `POST /api/templates/lint` request SHALL be issued until either (a) the user edits the body OR (b) the editor receives keyboard focus

#### Scenario: Body editor highlights Vento syntax

- **WHEN** the card body contains `{{ if isFirstRound }}hello{{ /if }}`
- **THEN** the rendered editor SHALL apply the `ventoHighlightStyle` mapping — `if`/`/if` resolve to the keyword colour and `isFirstRound` resolves to the variable-name colour

#### Scenario: Insert-variable helper inserts via insertAtCursor

- **WHEN** the user places the editor caret at character offset N within `card.body` and selects a variable named `user_input` from the helper
- **THEN** the helper SHALL invoke the editor's exposed `insertAtCursor("{{ user_input }}")` method
- **AND** the editor content SHALL contain `{{ user_input }}` inserted at offset N (with everything before N preserved and everything from N onward pushed right), the caret SHALL be positioned immediately after the inserted text, AND focus SHALL remain on the editor

#### Scenario: Mod-s does NOT trigger inside the card body editor

- **WHEN** the editor has keyboard focus
- **AND** the user presses `Ctrl+S` (or `Cmd+S` on macOS)
- **THEN** the editor SHALL NOT emit `save-request` (since `enableSaveShortcut` is `false` for this mount)
- **AND** the browser's default `Ctrl+S` behaviour SHALL proceed unintercepted by the editor

#### Scenario: Up button disabled on first card

- **WHEN** a `PromptEditorMessageCard` renders as the first card in the list
- **THEN** the up button SHALL be disabled and SHALL have `aria-label="上移"`

#### Scenario: Down button disabled on last card

- **WHEN** a `PromptEditorMessageCard` renders as the last card in the list
- **THEN** the down button SHALL be disabled and SHALL have `aria-label="下移"`

### Requirement: Card actions

The `usePromptEditor` composable SHALL implement `addCard()`, `deleteCard(id)`, `moveCardUp(id)` and `moveCardDown(id)` purely on the in-memory `cards` array with no network calls, leaving dirty tracking to recompute reactively. `addCard()` SHALL append a card with `id = crypto.randomUUID()`, `role = "system"` and `body = ""`; moves SHALL swap with the neighbour and SHALL be no-ops at the array ends, preserving all fields including `id`.

#### Scenario: Add card appends with default role system

- **WHEN** `addCard()` is called on a cards array of length N
- **THEN** the array length SHALL become N+1, the new last element SHALL have `role: "system"` and `body: ""`, AND the new element's `id` SHALL be a freshly generated UUID distinct from all other cards' `id` values

#### Scenario: Delete card removes by id

- **WHEN** `deleteCard("abc-123")` is called and a card with `id: "abc-123"` exists in the array
- **THEN** the array SHALL no longer contain any card with `id: "abc-123"` and the relative order of all other cards SHALL be unchanged

#### Scenario: Move-up swaps with predecessor

- **WHEN** `moveCardUp(id)` is called for the card at index 2 (out of indices 0..3)
- **THEN** that card SHALL move to index 1 and the previous index-1 card SHALL move to index 2

#### Scenario: Move-up no-op at first index

- **WHEN** `moveCardUp(id)` is called for the card at index 0
- **THEN** the array SHALL be unchanged

#### Scenario: Move-down swaps with successor

- **WHEN** `moveCardDown(id)` is called for the card at index 1 (out of indices 0..3)
- **THEN** that card SHALL move to index 2 and the previous index-2 card SHALL move to index 1

#### Scenario: Move-down no-op at last index

- **WHEN** `moveCardDown(id)` is called for the card at the last index
- **THEN** the array SHALL be unchanged

### Requirement: Per-card delete confirmation

Before a card is removed, the editor SHALL display a per-card inline confirmation prompt with the zh-TW message "確定刪除這則訊息？" and two buttons "確定" (Confirm) and "取消" (Cancel). The confirmation SHALL replace the body editor of the targeted card in-place (NOT a modal overlay) so focus and screen-reader flow remain on the card. Only on "確定" SHALL the composable's `deleteCard(id)` be called.

#### Scenario: Delete-button shows inline confirmation

- **WHEN** the user clicks the delete button on a card
- **THEN** the card body SHALL be replaced in-place by the confirmation prompt with "確定" and "取消" buttons; the rest of the card list SHALL remain rendered

#### Scenario: Cancel returns to editing

- **WHEN** the user clicks "取消" on the confirmation prompt
- **THEN** the card SHALL re-render its normal body editor with the same `body` content, AND `deleteCard()` SHALL NOT have been called

#### Scenario: Confirm triggers delete

- **WHEN** the user clicks "確定" on the confirmation prompt
- **THEN** `deleteCard(card.id)` SHALL be called and the card SHALL be removed from the rendered list

### Requirement: Pre-save validity guard

In cards mode the editor SHALL disable the "儲存" button unless `cards.length >= 1`, at least one card has `role === "user"`, and every card has `body.trim().length > 0`, mirroring the backend's `multi-message:no-user-message` and `multi-message:empty-message` checks. Each blocking condition SHALL show its context-appropriate zh-TW tooltip on the disabled button. The guard SHALL NOT apply in raw-text fallback mode, where the backend re-validates on save and render.

#### Scenario: Empty cards array disables save

- **WHEN** the cards array is `[]` in cards mode
- **THEN** the "儲存" button SHALL be disabled with the zh-TW tooltip "請至少新增一則訊息"
- **AND** the empty case SHALL be detected as `cards.length === 0`

#### Scenario: No user-role card disables save

- **WHEN** the cards array contains one or more cards but none has `role === "user"`
- **THEN** the "儲存" button SHALL be disabled with the zh-TW tooltip "請至少包含一則使用者訊息（傳送者：使用者）"

#### Scenario: Empty-body card disables save

- **WHEN** the cards array contains a user-role card but at least one card has `body.trim() === ""`
- **THEN** the "儲存" button SHALL be disabled with the zh-TW tooltip "請填入所有訊息的內容"

#### Scenario: Cards array with user message and non-empty bodies permits save

- **WHEN** the cards array contains at least one `system` and one `user` card and every card body has non-whitespace content
- **THEN** the "儲存" button SHALL be enabled (subject to the normal `isDirty` and `isSaving` checks)

#### Scenario: Validity guard does not apply in raw-text fallback mode

- **WHEN** the editor is in raw-text fallback mode
- **THEN** the validity guard SHALL NOT disable the "儲存" button — the button's enablement is governed only by `isDirty`/`isSaving` and the standard non-empty-string check on the textarea

