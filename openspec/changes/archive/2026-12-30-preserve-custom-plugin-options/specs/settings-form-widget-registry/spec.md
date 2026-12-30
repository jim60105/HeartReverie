# Spec Delta

## MODIFIED Requirements

### Requirement: `x-options-url` dynamic option fetching

`select`, `multi-select` and `combobox` SHALL fetch `x-options-url` (on `items` for arrays) with passphrase authentication on eligible mount and successful reload. Saved or draft `enabled: false` SHALL suppress automatic requests. A manual field request SHALL carry `X-HeartReverie-Options-Intent: manual`. Failure SHALL show an inline error and fall back to `enum` without blocking the form.

#### Scenario: Select widget fetches dynamic options

- **GIVEN** a schema property declares `enum: []` and `x-options-url: "/api/plugins/foo/proxy/models"`
- **WHEN** the `select` widget mounts for an enabled plugin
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

#### Scenario: Disabled at mount or remount
- **WHEN** settings have yet to load, loading failed, saved enabled is false or draft enabled is false
- **THEN** there SHALL be no automatic request, including after remount or revision changes

#### Scenario: Explicit option request
- **WHEN** the author activates the field’s fetch control while disabled with settings loaded
- **THEN** only that URL SHALL receive one authenticated GET with the manual header and return `{ options: Array<{ value: string, label: string }> }`; the action SHALL neither save nor enable the plugin

#### Scenario: Return to eligibility
- **WHEN** both loaded saved and draft settings permit automatic requests again
- **THEN** each mounted dynamic field SHALL fetch once without the manual header, ignoring stale responses and retaining selected values

#### Scenario: No enable switch
- **WHEN** a loaded form with neither enabled flag mounts a dynamic field
- **THEN** the field SHALL fetch normally

#### Scenario: Foreign origin or redirect
- **WHEN** an automatic or explicit option lookup resolves off-origin or receives a redirect
- **THEN** it SHALL send no request to the foreign origin or redirect destination, report a fetch error and preserve the edited selection

## ADDED Requirements

### Requirement: Manual entries alongside remote suggestions

A multi-select over open string items with `x-options-url` SHALL accept a typed value with Add or Enter independently of the option request. A declared item enum SHALL remain closed.

#### Scenario: Manual add while offline
- **WHEN** the author enters a value during loading or failure or when no fetched option offers it
- **THEN** the form SHALL append the trimmed nonempty string once, preserve selection order, and avoid form submission or duplicate entries

#### Scenario: Removal and re-entry
- **WHEN** an author removes a saved or typed unlisted value, adds it again and saves
- **THEN** the saved string array SHALL include it exactly once after reload, even if a refresh returned different suggestions

#### Scenario: Closed choices and composition
- **WHEN** an item enum restricts choices or Enter confirms an in-progress input composition
- **THEN** the widget SHALL NOT append a free-text entry
