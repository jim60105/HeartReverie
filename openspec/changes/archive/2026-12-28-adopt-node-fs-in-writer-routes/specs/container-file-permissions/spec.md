# Spec Delta

## ADDED Requirements

### Requirement: Route file writes ignore the umask

Story initialization, lore passage writes, prompt template writes and the lore files copied by a story branch SHALL leave the written file with mode `0o664` regardless of the process umask, whether or not the file existed before.

#### Scenario: New file under a restrictive umask
- **WHEN** a story is initialized, a lore passage or prompt template is created, or a story with lore is branched while the process umask is `0022`
- **THEN** each written file has mode `0664`

#### Scenario: Existing file with a narrower mode
- **WHEN** a lore passage or prompt template whose file has mode `0600` is saved again
- **THEN** the file has mode `0664`
