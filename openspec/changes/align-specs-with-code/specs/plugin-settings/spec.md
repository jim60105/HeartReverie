# plugin-settings

## MODIFIED Requirements

### Requirement: Settings-aware prompt-fragment rendering

`PluginManager.getPromptVariables()` SHALL consult each plugin's resolved settings before including any `promptFragments[].file` contribution. When the resolved `settings.enabled === false`, it SHALL skip every fragment of that plugin. The same gate SHALL apply in `PluginManager.getDynamicVariables()`: with `enabled === false`, the engine MUST NOT invoke the plugin's dynamic-variable provider. The names SHALL stay undefined, which a template renders as empty text.

#### Scenario: Disabled plugin contributes nothing to assembled prompt

- **WHEN** a plugin's resolved `enabled` is `false`
- **AND** the engine assembles a system prompt
- **THEN** none of the plugin's `promptFragments[]` files appear in the rendered output
- **AND** `PluginManager.getPromptVariables()` SHALL consult each plugin's resolved settings before including any `manifest.promptFragments[].file` contribution
- **AND** none of the plugin's `getDynamicVariables()` output appears in the rendered output
- **AND** `plugin_fragments` SHALL contain no entry for the unnamed fragments of the plugin
- **AND** every name the disabled plugin's dynamic-variable provider would have set SHALL be undefined, so that `{{ if name }}` is false and `{{ name }}` renders as empty text
