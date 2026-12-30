# Spec Delta

## MODIFIED Requirements

### Requirement: reloadOptionsOnSuccess triggers dynamic option refresh

When an action with `reloadOptionsOnSuccess: true` succeeds, the settings page SHALL fetch the options of every eligible field with `x-options-url` again and SHALL keep the edits in the form. The server answers these requests from the saved settings, so an action that tested unsaved values does not change the options until they are saved.

#### Scenario: Successful action with reload
- **WHEN** an action succeeds and its `reloadOptionsOnSuccess` is `true`
- **THEN** the page SHALL send one new request to the `x-options-url` of every eligible field without the manual header

#### Scenario: Successful action without reload
- **WHEN** an action succeeds and its `reloadOptionsOnSuccess` is absent or `false`
- **THEN** the page SHALL NOT fetch the options again

#### Scenario: Failed action does not reload
- **WHEN** an action fails
- **THEN** the page SHALL NOT fetch the options again, whatever `reloadOptionsOnSuccess` says

#### Scenario: Action succeeds while disabled
- **WHEN** an action with reload succeeds while saved or unsaved `enabled` is false
- **THEN** the action itself SHALL remain available and SHALL NOT cause any option GET or discard pending edits
