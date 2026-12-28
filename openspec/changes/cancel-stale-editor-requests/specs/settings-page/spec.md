# Spec Delta

## ADDED Requirements

### Requirement: Live validation applies only to the open plugin

The plugin settings page SHALL drop a pending live validation when the user opens another plugin or leaves the page. It SHALL ignore the answer to a validation request that is no longer the latest one or that belongs to a plugin that is no longer open.

#### Scenario: Another plugin is opened before the validation starts
- **WHEN** the user edits a field and opens another plugin's settings before the validation delay has passed
- **THEN** the page SHALL send no validation request for that edit, for either plugin

#### Scenario: Answer arrives after another plugin was opened
- **WHEN** the validation answer for the first plugin reports an error after the user has opened the second plugin
- **THEN** the page of the second plugin SHALL show no error from it and its save button SHALL stay enabled

#### Scenario: Page is left
- **WHEN** the user edits a field and leaves the plugin settings before the validation delay has passed
- **THEN** the page SHALL send no validation request for that edit
