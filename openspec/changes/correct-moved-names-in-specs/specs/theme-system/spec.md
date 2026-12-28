# Spec Delta

## ADDED Requirements

### Requirement: Built-in plugin stylesheets take colours from the theme

The CSS files of the built-in plugins under `plugins/` SHALL take text, border and accent colours from the custom properties of the theme system. A literal colour SHALL only appear as the last fallback inside `var()`.

#### Scenario: Built-in stylesheet sets a text colour
- **WHEN** `plugins/dialogue-colorize/styles.css` sets the colour of a dialogue
- **THEN** it SHALL do so with `var()` on a theme property
- **AND** a theme switch SHALL change that colour unless the reader chose an own one in the plugin settings

## MODIFIED Requirements

### Requirement: Reader components reference only declared host-palette variables across all colour families

Every CSS rule in the reader tree SHALL reference only custom properties declared in `reader-src/src/styles/theme.css`, across every host-palette family. The reader declares zero component-local variables today; a future legitimate one SHALL update the catch-all scenario to enumerate it. Colours without a host-palette token SHALL be inlined literally rather than wrapped in `var(--undeclared-name, literal-fallback)`.

#### Scenario: PluginSettingsPage dropdown panel uses declared backgrounds

- **WHEN** `reader-src/src/components/PluginSettingsPage.vue` is searched for `var(--bg-secondary` or `var(--bg-hover` or `var(--bg-primary` or `var(--bg-tertiary`
- **THEN** zero matches SHALL be found
- **AND** the `.dropdown-options` rule SHALL use `var(--item-bg, #2a2a2a)` for its background
- **AND** the `.dropdown-option:hover` and `.dropdown-option.highlighted` rules SHALL use `var(--btn-hover-bg, #3a3a3a)` for their backgrounds
- **AND** the rendered dropdown-options panel SHALL track the active theme: switching themes updates the panel and hover backgrounds without a page reload

#### Scenario: PromptPreview message card and role badge use declared or inlined backgrounds

- **WHEN** `reader-src/src/components/PromptPreview.vue` is searched for `var(--bg-secondary` or `var(--bg-tertiary` or `var(--bg-primary` or `var(--bg-hover`
- **THEN** zero matches SHALL be found
- **AND** the `.message-card` rule SHALL use `var(--item-bg, transparent)` for its background
- **AND** the `.role-badge` rule SHALL use the literal `rgba(127, 127, 127, 0.15)` directly (no `var()` wrapper) for its background, because no host-palette token semantically matches the neutral-pill register without clashing with the multi-coloured role labels

#### Scenario: PluginActionBar button hover uses declared button-hover token

- **WHEN** `reader-src/src/components/PluginActionBar.vue` is searched for `var(--panel-bg-hover` or `var(--bg-hover`
- **THEN** zero matches SHALL be found
- **AND** the `.plugin-action-btn:hover:not(:disabled)` rule SHALL use `var(--btn-hover-bg, rgba(255, 255, 255, 0.08))` for its background
- **AND** the rendered hover state SHALL track the active theme

#### Scenario: LlmSettingsPage helper text, input, button, and borders use declared variables

- **WHEN** `reader-src/src/components/LlmSettingsPage.vue` is searched for `var(--muted-color` or `var(--input-bg` or `var(--accent-color`
- **THEN** zero matches SHALL be found
- **AND** every helper-text rule that previously referenced `--muted-color` SHALL use `var(--text-italic, #888)` for its `color`
- **AND** every input/border rule that previously referenced `--muted-color` SHALL use `var(--text-italic, #888)` for its `border-color`
- **AND** the `.field-input` rule SHALL use `var(--item-bg, transparent)` for its `background`
- **AND** the `.btn.primary` rule SHALL use `var(--accent-solid, #4a90e2)` for its `background`
- **AND** the rendered helper text, inputs, and primary button SHALL track the active theme

#### Scenario: status colours (error/warn) deferred to a follow-up palette extension

- **WHEN** `reader-src/src/components/LlmSettingsPage.vue` is searched for `var(--error-color` or `var(--warn-color` or `var(--status-`
- **THEN** zero matches SHALL be found
- **AND** the `.status.error` rule SHALL use the literal `#c0392b` directly (no `var()` wrapper) for its `color`
- **AND** the `.status.warn`, `.status.warning` rule SHALL use the literal `#b07d2b` directly (no `var()` wrapper) for its `color`
- **AND** introducing host-palette tokens (`--status-error`, `--status-warn`) and re-wrapping these literals in `var()` calls SHALL be tracked as a separate change

#### Scenario: no undeclared host-palette names anywhere in the reader tree

- **WHEN** the entire reader source tree (`reader-src/src/components/**/*.vue` and `reader-src/src/styles/**/*.css` and `reader-src/src/components/**/*.css`) is searched for `var\(--(bg-(primary|secondary|tertiary|hover))|var\(--(text-(primary|secondary))|var\(--(border-primary)|var\(--muted-color|var\(--input-bg|var\(--accent-color|var\(--panel-bg-hover|var\(--error-color|var\(--warn-color`
- **THEN** zero matches SHALL be found
- **AND** the audited families SHALL include `--bg-*`, `--border-*`, `--muted-*`, `--input-*`, `--accent-*`, `--panel-*`, `--btn-*`, `--header-*`, `--section-*`, `--pill-*`, `--shadow-*`, `--page-*`, `--font-*`, `--settings-*`, `--reading-*`, `--selection-*`, `--divider`, and `--item-*`
- **AND** every `var(name, fallback)` call SHALL resolve `name` to a variable actually declared in `theme.css`
- **AND** colours for which no host-palette token exists SHALL be exempt `PROVIDED` the `var(--undeclared-name, literal-fallback)` pattern is replaced by inlining the literal directly
- **AND** the only such colours SHALL be status `error` and `warn`

#### Scenario: every remaining var() in the reader tree resolves to theme.css

- **WHEN** the audit is performed at change-application time (grep across the reader tree for `var(--…)`, cross-reference each match against the canonical declared list in `reader-src/src/styles/theme.css`)
- **THEN** the audit SHALL produce a complete enumeration table (one row per `var(--…)` reference) with each row classified as either "declared host palette" or "VIOLATION"
- **AND** the audit SHALL produce zero VIOLATION rows before the change can be marked complete
- **AND** future changes that introduce component-local CSS variables SHALL update this scenario to enumerate them as a third permitted category

## REMOVED Requirements

### Requirement: Plugin stylesheets use theme variables instead of hardcoded colours
**Reason**: It fixes the stylesheets of the `status` and `options` plugins, which are not part of this repository.
**Migration**: "Built-in plugin stylesheets take colours from the theme" keeps the rule for the plugins of this repository.
