# settings-form-widget-registry

## ADDED Requirements

### Requirement: Selected values that no option offers

The `select` and `multi-select` widgets SHALL also list every selected value that is not among their options, with the value as its label, so that the user sees it and can replace or remove it.

#### Scenario: Value of a select is no longer offered
- **WHEN** the saved value of a `select` field is not among the fetched options
- **THEN** the widget SHALL show it as the selected one until the user chooses another

#### Scenario: Value of a multi-select is no longer offered
- **WHEN** a saved value of a `multi-select` field is not among the fetched options
- **THEN** the widget SHALL show it with a checked box
- **AND** unchecking the box SHALL remove the value from the field

## MODIFIED Requirements

### Requirement: `x-options-url` dynamic option fetching

The `select`, `multi-select` and `combobox` widgets SHALL fetch their options from an `x-options-url` on the schema, or on `schema.items` for array types, at mount and again when an action with `reloadOptionsOnSuccess` succeeds. The request SHALL carry the passphrase header; the answer is `{ options: Array<{ value: string, label: string }> }`. A failed fetch SHALL show an inline error inside the widget, fall back to a declared `enum`, and never block form rendering.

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

#### Scenario: Fields with another widget
- **WHEN** a field has an `x-options-url` and `type: number`, `format: path` or `writeOnly: true`, or is an array with the keyword outside of `items`
- **THEN** the field SHALL keep its own widget, which fetches no options

#### Scenario: Answers arrive in the wrong order

- **WHEN** a widget has fetched its options again, and the answer to the older request arrives after the answer to the newer one
- **THEN** the widget SHALL keep the options of the newer answer

#### Scenario: Fetching again fails

- **WHEN** a widget shows fetched options and the next fetch fails
- **THEN** the widget SHALL display an inline error and offer the options of the declared `enum`
