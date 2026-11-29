# Lore Prompt Injection Specification

## Purpose

Defines how lore passages are transformed into template variables for injection into the Vento system prompt template.

## Requirements

### Requirement: lore_all Variable Generation

The lore system SHALL provide a `lore_all` template variable holding all in-scope, enabled lore passages concatenated with separator strings, each body rendered through Vento first. Rendering SHALL be two-pass: collect passage bodies into raw lore variables, then render each individual body against an immutable snapshot of those variables plus core template variables, re-generating `lore_all` and the other lore variables from the rendered bodies.


#### Scenario: Multiple passages concatenated with rendered content
- **WHEN** there are 3 enabled passages with priorities [100, 80, 60] and content ["Alice bio", "World of {{ series_name }}", "Plot setup"] and the current series is "fantasy"
- **THEN** `lore_all` SHALL be "Alice bio\n\n---\n\nWorld of fantasy\n\n---\n\nPlot setup" (sorted by priority descending, Vento syntax resolved)
- **AND** core variables such as `series_name` and `story_name` SHALL be part of the immutable first-pass snapshot used by the second rendering pass

#### Scenario: Single passage available
- **WHEN** there is 1 enabled passage with content "Only character description"
- **THEN** `lore_all` SHALL be "Only character description" (no separators)

#### Scenario: No passages in scope
- **WHEN** no lore passages are enabled or in-scope for the current story
- **THEN** `lore_all` SHALL be an empty string ""

#### Scenario: Passage with rendering error falls back to raw content
- **WHEN** a passage contains invalid Vento syntax `{{ broken( }}` alongside a valid passage with content "World rules"
- **THEN** `lore_all` SHALL contain the raw content of the broken passage (with invalid syntax preserved) concatenated with "World rules"

### Requirement: Tag-Specific Variable Generation

The lore system SHALL provide a `lore_<normalized_tag>` variable for each unique effective tag, normalizing tag names to lowercase identifiers with hyphens and spaces replaced by underscores and other non-alphanumeric characters removed; tags that normalize identically SHALL merge their passages. Each passage body SHALL be rendered through Vento with the same two-pass, immutable-snapshot approach as `lore_all`, after which the tag variables SHALL be re-generated from the rendered bodies.


#### Scenario: Character and world tags with Vento rendering
- **WHEN** there are passages with effective tags ["character", "world"] and content ["Alice bio", "The world of {{ series_name }}"] and the current series is "fantasy"
- **THEN** template variables `lore_character` SHALL be "Alice bio" and `lore_world` SHALL be "The world of fantasy"

#### Scenario: Hyphenated tag normalization
- **WHEN** passages have effective tag "comic-relief" with content ["Funny NPC"]
- **THEN** the template variable SHALL be `lore_comic_relief` (hyphen normalized to underscore)
- **AND** normalization SHALL also remove `non-alphanumeric/underscore` characters after lowercasing and replacing hyphens and spaces with underscores

#### Scenario: Multiple passages per tag
- **WHEN** there are 2 passages both tagged "character" with priorities [90, 70] and content ["Alice", "Bob"]
- **THEN** `lore_character` SHALL be "Alice\n\n---\n\nBob" (sorted by priority descending)

#### Scenario: Inter-lore reference in tag-specific variable
- **WHEN** a passage tagged "scenario" contains `{{ lore_character }}` and a passage tagged "character" contains "Alice the Brave"
- **THEN** `lore_scenario` SHALL contain "Alice the Brave" in place of the `{{ lore_character }}` reference after the second rendering pass

### Requirement: lore_tags Metadata Array
The lore system SHALL provide a `lore_tags` template variable containing an array of all unique effective tags found across in-scope passages.

#### Scenario: Multiple unique tags available
- **WHEN** in-scope passages have effective tags ["character", "world", "plot", "character"]
- **THEN** `lore_tags` SHALL be ["character", "world", "plot"] (unique tags only)

#### Scenario: No tags available
- **WHEN** no lore passages are in scope or all passages have no effective tags
- **THEN** `lore_tags` SHALL be an empty array []

### Requirement: Variable Namespacing
All lore-related template variables SHALL use the `lore_` prefix to prevent naming conflicts with other template variables.

#### Scenario: Namespace isolation
- **WHEN** lore passages have effective tags ["status", "config", "user"]
- **THEN** template variables SHALL be named `lore_status`, `lore_config`, `lore_user` (not conflicting with system variables)

#### Scenario: Reserved name handling
- **WHEN** effective tags include system-reserved names like "prompt" or "response"
- **THEN** variables SHALL be `lore_prompt` and `lore_response` (safely namespaced)

### Requirement: Prompt Integration

The lore retrieval engine in `writer/lib/lore.ts` SHALL be called by `renderSystemPrompt()` in `writer/lib/template.ts` with the active series/story context. It SHALL work in two passes over an immutable snapshot: collect all passage bodies and compute raw lore variables, then render each individual body through Vento against a snapshot of all first-pass lore variables plus core template variables, leaving that snapshot unmodified. Lore variables SHALL be re-generated from the rendered bodies.


#### Scenario: Variables computed at render time with immutable-snapshot two-pass rendering
- **WHEN** the system prompt is being rendered via `renderSystemPrompt()` with series "fantasy" and story "quest"
- **THEN** the lore retrieval engine SHALL first compute raw lore variables (the immutable snapshot), then render each individual passage body through Vento against that snapshot, re-generate lore variables from the rendered bodies, and make the final lore variables available in the Vento template context

#### Scenario: Variables integrated with existing variables
- **WHEN** the template is rendered with both existing template variables and lore variables
- **THEN** lore variables SHALL be merged with other template variables without conflicts

#### Scenario: Core variables accessible during lore rendering pass
- **WHEN** a lore passage references `{{ series_name }}` and the current series is "fantasy"
- **THEN** the second rendering pass SHALL resolve `{{ series_name }}` to "fantasy" because core variables are included in the immutable snapshot alongside the first-pass lore variables
- **AND** `story_name` SHALL likewise resolve to the current story identifier because both `series_name` and `story_name` are included in the immutable snapshot

### Requirement: Empty Variable Safety
All `lore_*` template variables for tags **discovered during the current scope scan** SHALL be present in the template context as empty strings if no passages match. Tags not discovered in any scope are NOT guaranteed to have variables — referencing an undiscovered tag in a Vento template may produce an undefined variable error.

#### Scenario: Discovered tag with no matching passages in scope
- **WHEN** a tag "location" exists in global scope but no location-tagged passages are enabled for the current story scope
- **THEN** `lore_location` SHALL be an empty string "" (the tag was discovered, so the variable exists)

#### Scenario: Empty lore state
- **WHEN** no lore passages exist at all for the current story
- **THEN** `lore_all` SHALL be an empty string "" and `lore_tags` SHALL be an empty array []
