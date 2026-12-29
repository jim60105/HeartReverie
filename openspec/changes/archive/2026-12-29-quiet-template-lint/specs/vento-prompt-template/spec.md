# vento-prompt-template

## MODIFIED Requirements

### Requirement: chapter_number is catalog-visible

The lint variable catalog SHALL include `chapter_number` (type `number`, source `core`) for `kind: "plugin-fragment"` and for no other kind, because `renderSystemPrompt()` passes it to plugin promptFragments only.

#### Scenario: Plugin-fragment lint catalog includes chapter_number

- **GIVEN** a plugin promptFragment whose source references `{{ chapter_number }}`
- **WHEN** `POST /api/templates/lint` runs against that fragment
- **THEN** the response `diagnostics[]` does not contain a `vento.unknown-variable` warning naming `chapter_number`

#### Scenario: Other templates do not receive chapter_number

- **WHEN** `system.md` contains `{{ chapter_number }}` and is linted
- **THEN** `diagnostics[]` SHALL contain a `vento.unknown-variable` warning naming `chapter_number`

#### Scenario: Preview fixture defaults chapter_number to 1

- **WHEN** `fixtureToContext({})` is invoked with an empty fixture
- **THEN** the returned context contains `chapter_number: 1`
- **AND** `injected[]` lists `"chapter_number"`
