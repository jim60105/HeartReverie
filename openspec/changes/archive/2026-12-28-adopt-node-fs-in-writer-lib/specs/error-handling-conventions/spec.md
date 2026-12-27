# Spec Delta

## MODIFIED Requirements

### Requirement: Catch block error classification

All catch blocks in `writer/` that handle filesystem operations SHALL distinguish `ENOENT` from other error types. Only the NotFound case MAY return a fallback value (empty array, null, default). All other errors SHALL either be rethrown or result in an error response with server-side logging.

#### Scenario: File legitimately does not exist
- **WHEN** a filesystem operation throws `ENOENT`
- **AND** the code path expects that the file/directory may not exist (e.g., first-time story creation, optional config file)
- **THEN** the catch block SHALL return the documented fallback value (empty array, null, or default)

#### Scenario: Unexpected filesystem error
- **WHEN** a filesystem operation throws an error that is NOT `ENOENT`
- **THEN** the catch block SHALL log the error with context (operation name, file path, error message)
- **AND** either rethrow the error or return an appropriate error response (5xx for server errors, 4xx for client errors)

#### Scenario: Pattern for NotFound classification
- **WHEN** a developer writes a new catch block for filesystem operations
- **THEN** the pattern SHALL be:
  ```typescript
  } catch (error) {
    if (isNotFound(error)) {
      return fallbackValue;
    }
    log.error(`[context] ${error}`);
    throw error;
  }
  ```
