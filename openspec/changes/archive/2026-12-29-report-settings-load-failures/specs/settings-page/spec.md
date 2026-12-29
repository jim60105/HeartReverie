# settings-page

## ADDED Requirements

### Requirement: Saved settings that cannot be loaded

When the reader cannot load the saved settings of a plugin, it SHALL report this with the reason. On opening the page it SHALL show the message instead of the form, so that nobody saves an empty form over the saved settings. On a reset it SHALL show an error notification and keep the edits.

#### Scenario: Reset fails
- **WHEN** the user resets the form and the request for the saved settings fails or the server answers with an error
- **THEN** the reader SHALL show an error notification that contains the `displayName` of the plugin
- **AND** the fields SHALL still contain the edits

#### Scenario: Opening the page fails
- **WHEN** the user opens the settings of a plugin, and the schema loads but the saved settings do not
- **THEN** the page SHALL show an error message and no form
