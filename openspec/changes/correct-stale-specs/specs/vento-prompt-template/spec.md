## MODIFIED Requirements

### Requirement: chapter_number is catalog-visible

The lint variable catalog SHALL include `chapter_number` (type `number`, source `core`) for `kind: "system"` and `kind: "plugin-fragment"`. The engine injects `chapter_number` into the render context for plugin promptFragments (see `renderSystemPrompt()` in `writer/lib/template.ts`); listing it as a core variable prevents false-positive `vento.unknown-variable` diagnostics in plugin fragments that legitimately reference it (for example `context-compaction/chapter-summary-instruction.md`).

#### Scenario: Plugin-fragment lint catalog includes chapter_number

- **GIVEN** a plugin promptFragment whose source references `{{ chapter_number }}`
- **WHEN** `POST /api/templates/lint` runs against that fragment
- **THEN** the response `diagnostics[]` does not contain a `vento.unknown-variable` warning naming `chapter_number`

#### Scenario: Preview fixture defaults chapter_number to 1

- **WHEN** `fixtureToContext({})` is invoked with an empty fixture
- **THEN** the returned context contains `chapter_number: 1`
- **AND** `injected[]` lists `"chapter_number"`
