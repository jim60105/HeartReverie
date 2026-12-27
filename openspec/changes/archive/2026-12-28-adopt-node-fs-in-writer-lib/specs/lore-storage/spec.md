# Spec Delta

## MODIFIED Requirements

### Requirement: Lore passages support lint and preview via lore: path

The lore storage layer SHALL be reachable from the templates route through `lore:` address forms covering the `global`, `series`, and `story` scopes, whose identifiers SHALL match the three scopes enumerated by `resolveLoreVariables()`. `<series>` and `<story>` segments SHALL be validated against a reserved-character and reserved-name denylist, and `<rel>` SHALL be containment-checked under the corresponding scope root before any file is read.

#### Scenario: Lore address forms resolve to scope roots

- **WHEN** the templates route resolves a `lore:` `templatePath`
- **THEN** `lore:global:<rel>` SHALL resolve to `${PLAYGROUND_DIR}/_lore/<rel>`
- **AND** `lore:series:<series>:<rel>` SHALL resolve to `${PLAYGROUND_DIR}/<series>/_lore/<rel>`
- **AND** `lore:story:<series>:<story>:<rel>` SHALL resolve to `${PLAYGROUND_DIR}/<series>/<story>/_lore/<rel>`

#### Scenario: Invalid scope segment characters are rejected

- **WHEN** a `<series>` or `<story>` segment contains `:`, `/`, `\`, NUL, `..`, a leading `_`, or the reserved name `lost+found`
- **THEN** the templates route SHALL reject the path

#### Scenario: Unicode scope segments remain valid

- **WHEN** a `<series>` or `<story>` segment contains other Unicode characters (e.g. CJK series names like `艾爾瑞亞`)
- **THEN** the segment SHALL be permitted because it round-trips through `readdir` and the existing playground tooling
- **AND** the denylist reserves the name `lost+found`; other Unicode characters (e.g. CJK series names like `艾爾瑞亞`) SHALL be permitted

#### Scenario: Relative lore path is containment-checked

- **WHEN** a `lore:` path provides `<rel>`
- **THEN** `<rel>` SHALL be subject to `isPathContained` + `realpath` containment under the corresponding scope root
- **AND** it SHALL reject `..` traversal

#### Scenario: Known scope and safe path resolves

- **GIVEN** `playground/demo/_lore/character/alice.md` exists
- **WHEN** the templates route resolves `templatePath: "lore:series:demo:character/alice.md"`
- **THEN** the resolved absolute path is `${PLAYGROUND_DIR}/demo/_lore/character/alice.md`

#### Scenario: Unknown scope is rejected

- **WHEN** the templates route receives `templatePath: "lore:bogus-scope:x.md"`
- **THEN** the response status is `400`
- **AND** the response body identifies the unknown scope

#### Scenario: Traversal is rejected

- **WHEN** the templates route receives `templatePath: "lore:series:demo:../../etc/passwd"`
- **THEN** the response status is `400`
- **AND** no file outside the lore directory is touched
