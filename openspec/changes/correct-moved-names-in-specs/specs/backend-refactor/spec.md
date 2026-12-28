# Spec Delta

## MODIFIED Requirements

### Requirement: Route handler extraction
All API route handlers SHALL live in separate route module files under `writer/routes/`, grouped by domain (auth, stories, chapters, chat, plugins, prompt).

#### Scenario: Route file structure
- **WHEN** the developer inspects the `writer/routes/` directory
- **THEN** each file contains route handlers for a single API domain

### Requirement: Dead code removal
The codebase SHALL NOT contain unused imports or constants.

#### Scenario: No unused declarations
- **WHEN** the codebase is inspected
- **THEN** no function, import, or constant is declared but never referenced
