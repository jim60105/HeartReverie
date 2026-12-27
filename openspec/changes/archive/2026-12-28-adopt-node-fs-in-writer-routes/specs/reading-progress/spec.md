# Spec Delta

## MODIFIED Requirements

### Requirement: Atomic file writes

All file writes SHALL use a unique temporary file name (`${file}.${randomUUID}.tmp`) followed by `rename` (POSIX atomic rename) to prevent corruption under concurrent access.

#### Scenario: Concurrent writes do not corrupt file

- **WHEN** two PUT requests race on the same file
- **THEN** the final file SHALL be valid JSON containing one complete entry (the last rename wins)
