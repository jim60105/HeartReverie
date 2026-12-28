# Spec Delta

## ADDED Requirements

### Requirement: Text utilities have plain function tests

`escapeHtml()` and `reinjectPlaceholders()` SHALL have dedicated unit tests that run as plain functions, without a Vue component context or DOM environment, using Vitest `describe`/`it`/`expect`. Functions that extract or render a plugin's tags are tested in the repository of that plugin.

#### Scenario: HTML escaping
- **WHEN** `escapeHtml()` receives a string with `<`, `>`, `&`, `"` characters
- **THEN** it SHALL return the string with all special characters replaced by HTML entities

#### Scenario: Placeholder reinsertion
- **WHEN** `reinjectPlaceholders()` receives HTML with comment placeholders and a map of extracted blocks
- **THEN** it SHALL replace each placeholder with the corresponding block content

## MODIFIED Requirements

### Requirement: FrontendHookDispatcher tests preserved

The `FrontendHookDispatcher` class SHALL have dedicated tests covering: handler registration, priority-ordered dispatch, context mutation propagation across handlers, and error isolation (a failing handler SHALL NOT prevent subsequent handlers from executing).

#### Scenario: Priority-ordered dispatch
- **WHEN** multiple handlers are registered for the same stage with different priorities
- **THEN** dispatch SHALL call them in ascending priority order

#### Scenario: Context mutation propagation
- **WHEN** a handler mutates the context object during dispatch
- **THEN** subsequent handlers SHALL receive the mutated context

#### Scenario: Handler registration
- **WHEN** a handler is registered for a hook stage
- **THEN** it SHALL be included in the dispatch chain for that stage

#### Scenario: Error isolation between handlers
- **WHEN** a handler throws an error during dispatch
- **THEN** subsequent handlers for the same stage SHALL still be executed

## REMOVED Requirements

### Requirement: Test coverage matching or exceeding current baseline
**Reason**: It fixes a number of test cases from the migration to Vitest and requires tests for parsers that moved to plugins.
**Migration**: None. The coverage threshold in CI guards the extent of the tests.

### Requirement: Parser and utility pure function tests
**Reason**: It requires tests for parsers that moved to plugins.
**Migration**: "Text utilities have plain function tests" keeps the two functions that are still in this repository.
