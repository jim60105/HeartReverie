# Settings page

## ADDED Requirements

### Requirement: Unreadable settings files are reported

When `GET /api/plugins` marks a plugin with `settingsUnreadable`, the reader SHALL show one warning notification on loading the plugins that contains the `displayName` of every such plugin. The settings page of the plugin SHALL show the path of the file instead of the form, and a button that calls `POST /api/plugins/:name/settings/set-aside` and then loads the settings again and emits them as `plugin-settings:changed`.

#### Scenario: Notification
- **WHEN** the reader loads the plugins, and one of two plugins has `settingsUnreadable: true`
- **THEN** it SHALL show one warning notification that names this plugin and not the other one

#### Scenario: File is set aside
- **WHEN** the user presses the button on the settings page and the server renames the file
- **THEN** the page SHALL show the name of the backup in a notification, and the form with the defaults
- **AND** the frontend of the plugin SHALL receive the defaults without a reload of the page

#### Scenario: Setting aside fails
- **WHEN** the user presses the button and the server answers with an error
- **THEN** the reader SHALL show an error notification, and the page SHALL still offer the button

#### Scenario: Saving is refused
- **WHEN** the user saves the form and the server answers with the type `plugin-settings:unreadable`
- **THEN** the reader SHALL show an error notification, and the fields SHALL still contain the edits

## MODIFIED Requirements

### Requirement: Saved settings that cannot be loaded

When the reader cannot load the saved settings of a plugin, it SHALL report this with the reason. On opening the page it SHALL show the message instead of the form, so that nobody saves an empty form over the saved settings. On a reset it SHALL show an error notification and keep the edits.

#### Scenario: Reset fails
- **WHEN** the user resets the form and the request for the saved settings fails or the server answers with an error
- **THEN** the reader SHALL show an error notification that contains the `displayName` of the plugin
- **AND** the fields SHALL still contain the edits

#### Scenario: Opening the page fails
- **WHEN** the user opens the settings of a plugin, and the schema loads but the saved settings do not
- **THEN** the page SHALL show an error message and no form
- **AND** when the server reports an unreadable settings file, the requirement "Unreadable settings files are reported" SHALL apply in addition
