# Spec Delta

## ADDED Requirements

### Requirement: Pending preview ends with the page

The template editor page SHALL drop a pending delayed preview when the user leaves the page.

#### Scenario: Page is left right after typing
- **WHEN** the user types into the editor and leaves the page before the delay has passed
- **THEN** the page SHALL send no `POST /api/templates/preview` request for that edit
