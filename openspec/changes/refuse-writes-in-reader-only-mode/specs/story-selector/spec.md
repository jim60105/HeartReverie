# Spec delta: story-selector

## ADDED Requirements

### Requirement: Failed creation of a story is shown

When the server refuses to create a story, `StorySelector.vue` SHALL show the reason in an element with `role="alert"`, keep the typed name, and SHALL NOT load or open a story. The message SHALL disappear with the next attempt.

#### Scenario: Server refuses
- **WHEN** `createStory()` rejects with an error
- **THEN** the selector SHALL show the message of the error, and the text field SHALL still contain the name
