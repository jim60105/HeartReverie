# settings-form-widget-registry

## Purpose

Defines the schema-driven plugin settings form renderer: a per-mount widget registry, the recursive `<SchemaField>` component, and dynamic option fetching for select-family widgets. Phase 1 deliberately excludes plugin-supplied widgets — the registry is owned exclusively by the core.

## Requirements

### Requirement: Widget registry factory and resolution

The frontend SHALL provide a `WidgetRegistry` class and a `createDefaultWidgetRegistry()` factory populating a fresh instance with the built-in widget set. `resolve(schema)` SHALL return the descriptor whose `match(schema)` predicate yields the highest positive priority, `0` meaning no match, and fall back to the built-in text widget otherwise. `PluginSettingsPage.vue` SHALL call the factory once in `setup` and `provide()` the registry to its `<SchemaField>` subtree.

#### Scenario: Default registry contains the phase-1 widget set

- **WHEN** a caller invokes `createDefaultWidgetRegistry()`
- **THEN** the returned registry SHALL contain descriptors for at least: `select`, `multi-select`, `tags`, `repeater`, `object-fieldset`, `color`, `masked-secret`, `range-number`, `path-picker`, `checkbox`, `combobox`, and a fallback `text` widget

#### Scenario: Resolution prefers the highest-priority match

- **GIVEN** the registry contains a `select` widget with `match` returning `30` for schemas with `enum`
- **AND** a `multi-select` widget with `match` returning `60` for schemas with `type=array` and `items.enum`
- **WHEN** the registry resolves a schema declaring both `type=array` and `items.enum`
- **THEN** the registry SHALL return the `multi-select` descriptor
- **AND** the descriptor predicate SHALL be typed `match(schema): number` and the public resolver `resolve(schema): WidgetDescriptor`

#### Scenario: Resolution falls back to text widget on no match

- **WHEN** the registry resolves a schema for which no descriptor's `match` returns a positive number
- **THEN** the registry SHALL return the built-in fallback `text` widget descriptor

#### Scenario: Each settings page mount uses its own registry instance

- **WHEN** `PluginSettingsPage.vue` mounts twice (e.g., navigation away and back)
- **THEN** each mount SHALL call `createDefaultWidgetRegistry()` and own its own registry instance
- **AND** the factory SHALL return a new instance on every call, with no module-level singleton, and the mount SHALL provide it to its `<SchemaField>` subtree via a typed `FormContext` injection key

### Requirement: Phase-1 prohibition on plugin-supplied widgets

Phase 1 SHALL NOT expose any mechanism for plugins to register widgets in the registry. The frontend `register(hooks)` context shape SHALL NOT gain a widget-registration method in phase 1. Adding plugin-supplied widgets requires a separate `plugin-core` capability delta in a future change.

#### Scenario: Plugin frontend register context omits widget registration

- **WHEN** a frontend plugin module exports `register(context)`
- **THEN** `context` SHALL NOT contain a `registerWidget`, `addWidget`, or equivalent method in phase 1

### Requirement: Recursive `<SchemaField>` form renderer

The frontend SHALL provide a `<SchemaField>` Vue single-file component accepting `{ schema, path, modelValue, errors, context }` props, emitting `update:modelValue`, and rendering the resolved widget, with `object-fieldset` and `repeater` rendering `<SchemaField>` recursively to arbitrary depth. `path` SHALL be a JSON-Pointer-shaped string such as `items[2].notifyTitle`, and `errors` SHALL contain only errors filtered to `path` or its descendants.

#### Scenario: Nested object schema renders nested fieldsets

- **GIVEN** a schema of the form `{ type: object, properties: { outer: { type: object, properties: { inner: { type: string } } } } }`
- **WHEN** `<SchemaField>` renders with this schema at path `""`
- **THEN** the output SHALL contain a fieldset for `outer` whose body contains a fieldset for `outer.inner`

#### Scenario: Array of object renders repeater that recursively expands each row

- **GIVEN** a schema of the form `{ type: array, items: { type: object, properties: { title: { type: string } } } }` with a model value of two items
- **WHEN** `<SchemaField>` renders with this schema
- **THEN** the output SHALL contain two collapsible rows, each containing a recursive `<SchemaField>` for `items[i].title`

#### Scenario: Errors are scoped to the field's own path

- **GIVEN** validation errors `[ { path: "outer.inner", ... }, { path: "other", ... } ]`
- **WHEN** `<SchemaField>` renders the `outer.inner` field
- **THEN** that field's error list SHALL contain only the first error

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

### Requirement: Selected values that no option offers

The `select` and `multi-select` widgets SHALL also list every selected value that is not among their options, with the value as its label, so that the user sees it and can replace or remove it.

#### Scenario: Value of a select is no longer offered
- **WHEN** the saved value of a `select` field is not among the fetched options
- **THEN** the widget SHALL show it as the selected one until the user chooses another

#### Scenario: Value of a multi-select is no longer offered
- **WHEN** a saved value of a `multi-select` field is not among the fetched options
- **THEN** the widget SHALL show it with a checked box
- **AND** unchecking the box SHALL remove the value from the field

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
