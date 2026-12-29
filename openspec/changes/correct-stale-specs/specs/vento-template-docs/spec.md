## MODIFIED Requirements

### Requirement: Template variable reference

The documentation SHALL list all available template variables with their types and descriptions, including lore-codex variables and plugin-provided dynamic variables.

#### Scenario: Template variable reference
- **WHEN** a user reads the documentation
- **THEN** they SHALL find a complete listing of all available template variables (`previous_context`, `user_input`, `isFirstRound`, `plugin_fragments`, `series_name`, `story_name`, lore variables, and plugin-dynamic variables) with each variable's type and description
- **AND** `previous_context` SHALL be documented as an array of strings holding stripped chapter contents in numerical order
- **AND** `user_input` SHALL be documented as a string holding the raw user message
- **AND** `isFirstRound` SHALL be documented as a boolean indicating the first round with no existing chapter content
- **AND** `plugin_fragments` SHALL be documented as an array of strings of plugin-contributed prompt fragment bodies, ordered by the `priority` of the fragments
- **AND** `series_name` / `story_name` SHALL be documented as string identifiers of the active story
- **AND** `lore_all` / `lore_<tag>` / `lore_tags` SHALL be documented as lore-codex variables, and the way in which plugins provide dynamic variables SHALL be described
- **AND** the documentation SHALL state that the `scenario` variable from earlier versions is no longer provided, lore variables having replaced it
