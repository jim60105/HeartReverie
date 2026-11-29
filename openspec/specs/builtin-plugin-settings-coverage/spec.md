# Builtin Plugin Settings Coverage

## Purpose

Defines the universal `enabled` toggle and the settings-schema coverage every built-in plugin shipped with the core engine must satisfy, so operators can disable plugins centrally and configure per-plugin behaviour from the reader's plugin-settings page.

## Requirements

### Requirement: Universal `enabled` setting for every built-in plugin

Every built-in plugin SHALL declare a top-level `enabled` boolean entry in its `settingsSchema`, with `default: true` and zh-TW `title` / `description`. When the resolved `enabled` is `false`, the engine SHALL withhold that plugin's prompt fragments, dynamic variables, and action buttons, and the plugin SHALL return early from frontend hooks and no-op its `action-button:click` handlers. `promptStripTags` and `displayStripTags` SHALL remain ungated so historical content still renders cleanly.

#### Scenario: Disabled plugin suppresses prompt fragments

- **WHEN** an operator sets `PUT /api/plugins/start-hints/settings` body `{ "enabled": false }`
- **AND** a chapter is generated immediately afterwards
- **THEN** the assembled system prompt MUST NOT contain any text from `plugins/start-hints/start-hints.md`
- **AND** the omission SHALL be enforced centrally in `PluginManager.getPromptVariables()`
- **AND** the omission SHALL cover every `promptFragments[].file` contribution from that plugin

#### Scenario: Disabled plugin contributes no dynamic variables

- **WHEN** an operator disables a plugin that declares dynamic variables
- **THEN** `getDynamicVariables()` SHALL omit every dynamic-variable contribution from that plugin from the rendered system prompt

#### Scenario: Disabled plugin's frontend hooks and click handlers no-op

- **WHEN** the resolved `enabled` for a plugin is `false` and its registered frontend hook callback runs
- **THEN** the handler SHALL return early at the top with no side effects
- **AND** its registered `action-button:click` handler SHALL no-op at click time, even if a stale `GET /api/plugins/action-buttons` cache still lists the button

#### Scenario: Disabled plugin's action button is hidden

- **WHEN** the operator sets `PUT /api/plugins/polish/settings` body `{ "enabled": false }`
- **AND** the reader fetches `GET /api/plugins/action-buttons`
- **THEN** the response MUST NOT include the polish-plugin's action button entry
- **AND** the filter SHALL drop the plugin's `actionButtons` entries from the response

#### Scenario: Strip-tag declarations remain active when disabled

- **WHEN** the operator sets `PUT /api/plugins/thinking/settings` body `{ "enabled": false }`
- **AND** a previously-saved chapter contains a `<think>...</think>` block
- **THEN** the chapter's rendered HTML MUST still have the `<think>` block stripped (per the plugin's `displayStripTags` declaration)

### Requirement: Settings page covers six new plugins

The reader's plugin-settings page SHALL render a settings card for each of `dialogue-colorize`, `polish`, `response-notify`, `start-hints`, `thinking`, and `user-message`, driven by the new `settingsSchema` block in their `plugin.json`. Default values for every new entry SHALL reproduce today's behaviour exactly, so a user who never opens the settings page sees zero behavioural change.

#### Scenario: Default-only settings reproduce baseline behaviour

- **WHEN** a user installs the image and never visits the plugin-settings page
- **THEN** every plugin's runtime behaviour MUST be byte-identical to the pre-change behaviour for the same input

#### Scenario: Each plugin card exposes its declared entries

- **WHEN** the reader opens the plugin-settings page
- **THEN** every listed plugin SHALL show a card with these entries: `dialogue-colorize` — `enabled`, `dialogueColor`, `enabledQuoteStyles`; `polish` — `enabled`; `response-notify` — `enabled`, `notifyTitle`, `notifyBody`, `notifyWhenVisible`, `notifyLevel`; `start-hints` — `enabled`; `thinking` — `enabled`, `injectInstruction`, `defaultCollapsed`, `completeSummaryLabel`, `streamingSummaryLabel`; `user-message` — `enabled`

### Requirement: Per-plugin handler honours its own settings at runtime

Plugins whose runtime output depends on a non-`enabled` setting (e.g., `dialogue-colorize.dialogueColor`, `thinking.defaultCollapsed`, `response-notify.notifyWhenVisible`, `response-notify.notifyLevel`) SHALL read the resolved setting at each hook invocation via `context.getSettings()` so that user changes take effect without a page reload.

Plugins MUST NOT cache resolved settings across hook invocations beyond the lifetime of a single invocation.

#### Scenario: Settings update is observed by the next hook invocation

- **WHEN** the user changes `dialogue-colorize.dialogueColor` from `""` to `"#aa5500"` on the settings page
- **AND** the reader receives the `plugin-settings:changed` event
- **AND** the chapter renderer re-dispatches `frontend-render`
- **THEN** the next paint MUST use `#aa5500` for dialogue quote highlights
