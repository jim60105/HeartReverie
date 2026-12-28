# Spec Delta

## ADDED Requirements

### Requirement: Plugin settings pages do not share state

The plugin settings page SHALL create a new page instance for every plugin that the user opens. A timer or an answer that belongs to one plugin SHALL NOT change the page of another plugin, and the event `plugin-settings:changed` SHALL name the plugin whose settings were saved.

#### Scenario: Another plugin is opened before the validation starts
- **WHEN** the user edits a field and opens another plugin's settings before the validation delay has passed
- **THEN** the page SHALL send no validation request for that edit, for either plugin

#### Scenario: Settings arrive after another plugin was opened
- **WHEN** the settings of the first plugin arrive after the user has opened the second plugin
- **THEN** the page SHALL still show the settings of the second plugin

#### Scenario: Validation answer arrives after another plugin was opened
- **WHEN** the validation answer for the first plugin reports an error after the user has opened the second plugin
- **THEN** the page of the second plugin SHALL show no error from it and its save button SHALL stay enabled

#### Scenario: Save finishes after another plugin was opened
- **WHEN** the server confirms a save for the first plugin after the user has opened the second plugin
- **THEN** `plugin-settings:changed` SHALL carry the name and the saved settings of the first plugin
- **AND** the page SHALL still show the settings of the second plugin

#### Scenario: Page is left
- **WHEN** the user edits a field and leaves the plugin settings before the validation delay has passed
- **THEN** the page SHALL send no validation request for that edit

### Requirement: Only the latest validation counts

The plugin settings page SHALL ignore the answer to a live validation request when it has sent a newer one.

#### Scenario: Answers arrive in the wrong order
- **WHEN** the answer to an older validation reports an error after the answer to a newer one reported none
- **THEN** the page SHALL show no error and its save button SHALL stay enabled
