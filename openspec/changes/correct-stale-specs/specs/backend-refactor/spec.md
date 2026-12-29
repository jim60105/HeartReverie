## MODIFIED Requirements

### Requirement: Route handler extraction
All API route handlers SHALL live in separate route module files under `writer/routes/`, one domain per module, such as `auth.ts`, `stories.ts`, `templates.ts` and `ws.ts`. A module MAY keep helpers in files that share its name as a prefix.

#### Scenario: Route file structure
- **WHEN** the developer inspects the `writer/routes/` directory
- **THEN** each file SHALL contain the route handlers of a single API domain or helpers of such a file
