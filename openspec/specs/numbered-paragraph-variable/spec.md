# numbered-paragraph-variable Specification

## Purpose

Defines the canonical chapter paragraph-segmentation function and the reserved `numbered_paragraphs` Vento variable. The segmentation is the SOLE source of truth shared by the prompt-side variable shown to the LLM and the `insertAfterParagraph` resolution used by the insert write mode (capability `chapter-paragraph-insertion`), guaranteeing that the indices the model sees match the indices the splice resolves against.

## Requirements

### Requirement: Canonical chapter paragraph segmentation

The engine SHALL provide one deterministic segmentation function (e.g. `splitChapterParagraphs`) as the sole source of truth for both `numbered_paragraphs` and `insertAfterParagraph` resolution, masking stripped spans with equal-length whitespace, splitting on runs of two or more newlines, dropping empty segments and numbering survivors 1..N. Each paragraph SHALL return its 1-based `index`, trimmed visible `text` and raw `start`/`end` offsets, and segmentation SHALL be stable.

#### Scenario: Masking preserves UTF-16 length and line structure

- **WHEN** the function builds the masked view
- **THEN** it SHALL use the same combined `promptStripTags` patterns as chapter history and the `draft` variable, replacing each stripped UTF-16 code unit with a space except newline units, which MAY be preserved to keep line structure, and an astral character occupying two code units SHALL become two spaces
- **AND** free-form length-changing stripping or per-code-point replacement that collapses surrogate pairs SHALL NOT be used, so the masked view has the same `.length` as the raw content and every offset maps 1:1
- **AND** CRLF input SHALL be supported: `\r\n` sequences SHALL be treated as newlines and preserved so `indexing/slicing` offsets remain exact
- **AND** because masked content is whitespace, a stripped block surrounded by blank lines SHALL NOT split a visible paragraph, and a stripped-only region between two visible paragraphs SHALL collapse into inter-paragraph whitespace
- **AND** numbering the same content twice SHALL yield identical indices, texts and offsets, and a chapter with no non-empty masked paragraph SHALL yield an empty list with count 0

#### Scenario: blank-line-delimited paragraphs are numbered 1..N

- **WHEN** a chapter's scrubbed content is `段落一。\n\n段落二。\n\n段落三。`
- **THEN** the function SHALL return three paragraphs numbered 1, 2, 3 with texts `段落一。`, `段落二。`, `段落三。`

#### Scenario: stripped tags are excluded from numbering

- **WHEN** a chapter contains `<user_message>玩家輸入</user_message>\n\n正文段落。` and the loaded plugin set declares `promptStripTags: ["user_message"]`
- **THEN** the `<user_message>` block SHALL be masked (replaced by equal-length whitespace) and SHALL NOT be counted as a paragraph
- **AND** the masked patterns SHALL be obtained from `pluginManager.getStripTagPatterns()`
- **AND** `正文段落。` SHALL be numbered paragraph 1

#### Scenario: stripped tag between two paragraphs does not merge or split them

- **WHEN** a chapter contains `第一段。\n\n<image>…### … ###…</image>\n\n第二段。` and `image` is among the masked patterns
- **THEN** the function SHALL return exactly two visible paragraphs (`第一段。`, `第二段。`) numbered 1 and 2
- **AND** the masked `<image>` region SHALL collapse into inter-paragraph whitespace, so an `insertAfterParagraph: 1` splice SHALL resolve to paragraph 1's `end` offset (before the masked region), never inside the stripped block

#### Scenario: mask preserves length so raw offsets are exact

- **WHEN** a chapter mixes stripped tags and prose
- **THEN** the masked view SHALL have the same byte length as the raw content
- **AND** every returned paragraph's `start`/`end` offsets SHALL index the raw string such that slicing `[start, end)` yields that paragraph's raw source span

#### Scenario: leading/trailing blank lines do not create empty paragraphs

- **WHEN** a chapter's scrubbed content is `\n\n  \n第一段。\n\n\n\n第二段。\n\n`
- **THEN** the function SHALL return exactly two paragraphs (`第一段。`, `第二段。`) numbered 1 and 2

#### Scenario: raw offsets address the original string

- **WHEN** a chapter raw string contains stripped tags interleaved with prose
- **THEN** each returned paragraph's `start`/`end` offsets SHALL index into the ORIGINAL raw string such that slicing `[start, end)` yields that paragraph's source span
- **AND** an insertion resolved "after paragraph N" SHALL use paragraph N's `end` offset (skipping into the inter-paragraph gap) as the splice point

#### Scenario: empty chapter yields zero paragraphs

- **WHEN** a chapter's scrubbed content is empty or whitespace-only
- **THEN** the function SHALL return an empty list with count 0

### Requirement: numbered_paragraphs reserved Vento variable

The engine SHALL inject a reserved Vento variable `numbered_paragraphs` for plugin-action runs: a pre-rendered string in `insert` mode, derived from the canonical segmentation of the highest-numbered chapter read inside the generation lock with one numbered entry per paragraph separated by blank lines, and the empty string in all other modes. Because it is reserved, an `extraVariables` override SHALL be rejected with HTTP 400 `plugin-action:extra-variables-collision`.

#### Scenario: numbered_paragraphs is populated in insert mode

- **WHEN** an insert-mode run is dispatched against a chapter with three numbered paragraphs
- **THEN** the rendered prompt SHALL receive `numbered_paragraphs` as a non-empty string containing each paragraph's 1-based sequence number alongside its text, separated by blank lines
- **AND** the variable's declared `type` SHALL be `string`

#### Scenario: numbered_paragraphs is empty outside insert mode

- **WHEN** an append-, replace-, or discard-mode run is dispatched
- **THEN** `numbered_paragraphs` SHALL be the empty string

#### Scenario: numbered_paragraphs override is rejected

- **WHEN** a request sends `"extraVariables": { "numbered_paragraphs": "fake" }`
- **THEN** the route SHALL reject with HTTP 400 `plugin-action:extra-variables-collision` and SHALL NOT load any chapter content

#### Scenario: shown indices match splice resolution

- **WHEN** the LLM is shown `numbered_paragraphs` with paragraph index 2 reading `他轉過身。` and returns an insertion `insertAfterParagraph: 2`
- **THEN** the engine SHALL splice that insertion immediately after the same `他轉過身。` paragraph in the chapter file
