## MODIFIED Requirements

### Requirement: `x-options-url` dynamic option fetching

The `select`, `multi-select` and `combobox` widgets SHALL honour an `x-options-url` keyword on the schema, or on `schema.items` for array types, fetching it with the passphrase header at mount, and again when an action with `reloadOptionsOnSuccess` succeeds, and expecting `{ options: Array<{ value: string, label: string }> }` as the available options. A failed fetch SHALL show an inline error inside the widget, fall back to a declared `enum`, and never block form rendering. A widget SHALL ignore an answer that a newer request of the same widget has overtaken.

#### Scenario: Select widget fetches dynamic options

- **GIVEN** a schema property declares `enum: []` and `x-options-url: "/api/plugins/foo/proxy/models"`
- **WHEN** the `select` widget mounts
- **THEN** the widget SHALL issue a `GET` to that URL with the passphrase header
- **AND** populate its options from the response's `options` array

#### Scenario: Failed fetch falls back to declared enum

- **GIVEN** a property declares both `enum: ["a","b"]` and an `x-options-url` whose fetch fails
- **WHEN** the widget renders
- **THEN** the widget SHALL display an inline error
- **AND** still expose `"a"` and `"b"` as selectable options

#### Scenario: Answers arrive in the wrong order

- **WHEN** a widget has fetched its options again, and the answer to the older request arrives after the answer to the newer one
- **THEN** the widget SHALL keep the options of the newer answer

#### Scenario: Fetching again fails

- **WHEN** a widget shows fetched options and the next fetch fails
- **THEN** the widget SHALL display an inline error and offer the options of the declared `enum`
