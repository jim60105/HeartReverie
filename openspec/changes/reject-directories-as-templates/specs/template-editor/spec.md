# Spec Delta

## ADDED Requirements

### Requirement: Directories are no templates

If a template path names a directory, `GET /api/templates/source` SHALL answer 404 and `PUT /api/templates` SHALL answer 409, both as Problem Details. A refused write SHALL change nothing on disk.

#### Scenario: Read a directory
- **GIVEN** `folder.md` is a directory in the global lore directory
- **WHEN** a client requests `GET /api/templates/source?templatePath=lore:global:folder.md`
- **THEN** the server SHALL answer 404

#### Scenario: Save to the name of a directory
- **GIVEN** `folder.md` is a directory in the global lore directory, and `folder.md.bak` exists next to it
- **WHEN** a client sends `PUT /api/templates` with `templatePath: "lore:global:folder.md"`
- **THEN** the server SHALL answer 409
- **AND** the directory and `folder.md.bak` SHALL be unchanged, and no new file SHALL exist
