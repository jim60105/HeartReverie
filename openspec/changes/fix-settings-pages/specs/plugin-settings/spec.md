# Spec delta: plugin-settings

## MODIFIED Requirements

### Requirement: `plugin-settings:changed` broadcast

A successful `PUT /api/plugins/:name/settings` SHALL make the reader emit `plugin-settings:changed` with `{ name, settings }`, in which top-level `writeOnly` fields are `null`; a failed one SHALL NOT. The settings store SHALL refresh its cached entry for `name` from it without a fetch. The chapter renderer SHALL debounce 50 ms and re-dispatch `frontend-render` and `display-strip-tags` for the currently-mounted chapter when the changed plugin contributes to either hook.

#### Scenario: Settings save triggers re-render

- **WHEN** the user saves new settings on the plugin-settings page
- **AND** the PUT returns 2xx
- **THEN** the chapter view updates within 100 ms without a page reload
- **AND** the settings store SHALL refresh its cached entry from the event payload with no follow-up fetch and bump the reactive revision counter
- **AND** the action-button strip SHALL re-fetch `/api/plugins/action-buttons`

#### Scenario: New value of a write-only field
- **WHEN** the user types a new value into a field with `writeOnly: true` and saves it successfully
- **THEN** the `PUT` request SHALL contain the value, and the payload of the event SHALL contain `null` for the field

#### Scenario: Failed save does not broadcast

- **WHEN** `PUT /api/plugins/:name/settings` responds with a non-2xx status
- **THEN** no `plugin-settings:changed` event SHALL be emitted
