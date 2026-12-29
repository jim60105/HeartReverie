## MODIFIED Requirements

### Requirement: Action button pending state and error surfacing

When a button is clicked, the bar SHALL hold a `pendingKey` of the form `${pluginName}:${buttonId}` until the `action-button:click` dispatch promise settles, rendering only that button disabled and ignoring re-clicks on that exact key. If the handler throws or rejects, the frontend hook dispatcher SHALL surface the error through the existing toast notification system (`useNotification()`), even when the handler has emitted a notification itself.

#### Scenario: Disabled state during dispatch
- **WHEN** the user clicks a button and the `action-button:click` dispatch is still pending
- **THEN** that button SHALL render disabled and clicks SHALL be ignored until the dispatch promise settles

#### Scenario: Qualified pending key prevents collision across plugins
- **WHEN** plugin A and plugin B each declare a button with the same `id` (e.g., `"refresh"`) and the user clicks plugin A's button
- **THEN** only the `pendingKey` `"plugin-a:refresh"` SHALL be marked pending — plugin B's `"plugin-b:refresh"` button SHALL remain clickable

#### Scenario: Default error notification on handler rejection
- **WHEN** an `action-button:click` handler rejects with an error
- **THEN** the dispatcher SHALL emit an error toast via the notification system that contains `<plugin name>:<button id>` and the error message

#### Scenario: Action bar hidden when ChatInput is hidden
- **WHEN** the current view state does not satisfy `showChatInput` (e.g. the user is not on the last chapter and story is not empty)
- **THEN** the layout SHALL not instantiate `PluginActionBar`, regardless of whether plugins have registered action buttons
