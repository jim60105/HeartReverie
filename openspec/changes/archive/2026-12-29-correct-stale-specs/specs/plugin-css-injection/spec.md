## MODIFIED Requirements

### Requirement: CSS file declaration in manifest

Plugins MAY declare a `frontendStyles` field in their `plugin.json` manifest: an array of relative `.css` paths within the plugin's root directory. The plugin loader SHALL validate every declared path, rejecting non-`.css` entries and anything that does not resolve inside the plugin directory after symlink-safe canonicalization, and SHALL log each invalid, missing, or out-of-bounds path with the plugin name without aborting plugin loading.

#### Scenario: Plugin declares valid CSS files
- **WHEN** a plugin's `plugin.json` contains `"frontendStyles": ["styles.css", "themes/dark.css"]` and both files exist within the plugin directory
- **THEN** the loader SHALL record the canonicalized paths and expose them as loadable CSS assets for the plugin

#### Scenario: Plugin declares a path outside its directory
- **WHEN** a plugin's `plugin.json` contains `"frontendStyles": ["../other-plugin/leak.css"]`
- **THEN** the loader SHALL log a warning identifying the plugin and the offending path, and SHALL skip that entry while continuing to load the rest of the plugin

#### Scenario: Plugin declares a non-CSS file
- **WHEN** a plugin's `plugin.json` contains `"frontendStyles": ["script.js"]`
- **THEN** the loader SHALL log a warning and skip the entry because only `.css` extensions are permitted

#### Scenario: Plugin omits frontendStyles field
- **WHEN** a plugin's manifest does not declare `frontendStyles`
- **THEN** the loader SHALL default the field to an empty array and the plugin SHALL load without any CSS injection

#### Scenario: Duplicate entries deduplicated
- **WHEN** a plugin's `plugin.json` contains `"frontendStyles": ["styles.css", "styles.css"]` (same path listed twice)
- **THEN** the loader SHALL deduplicate by resolved path and include the entry only once in the validated array

#### Scenario: Leading `./` prefix normalization
- **WHEN** a plugin's `plugin.json` contains `"frontendStyles": ["./styles.css"]`
- **THEN** the loader SHALL normalize the entry to `"styles.css"` (strip the leading `./`) before storing it in the canonical array

#### Scenario: Deterministic ordering within a plugin
- **WHEN** a plugin declares `"frontendStyles": ["base.css", "theme.css", "overrides.css"]`
- **THEN** the loader SHALL preserve the declared array order, and the CSS files SHALL be loaded in that order, yielding a deterministic cascade within the plugin
