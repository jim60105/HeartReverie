# Spec Delta

## ADDED Requirements

### Requirement: A directory is not a passage

When the path of a passage request names a directory, the server SHALL answer with a client error in RFC 9457 Problem Details format and SHALL leave the directory and its content unchanged.

#### Scenario: Read or delete a directory
- **WHEN** a client sends `GET` or `DELETE` to `/api/lore/global/folder.md` and `folder.md` is a directory, empty or not
- **THEN** the server SHALL return status 404
- **AND** the directory SHALL still exist

#### Scenario: Save over a directory
- **WHEN** a client sends a valid `PUT` to `/api/lore/global/folder.md` and `folder.md` is a directory
- **THEN** the server SHALL return status 409
