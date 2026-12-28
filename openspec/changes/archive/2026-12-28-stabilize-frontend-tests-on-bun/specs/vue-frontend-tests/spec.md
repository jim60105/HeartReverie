# Spec Delta

## ADDED Requirements

### Requirement: Unmocked requests stay local and fail the test file

The frontend test environment SHALL answer every HTTP request that a test makes through `fetch` and that no test double handles, without opening a connection. When such a request is made before the last test hook of its file has run, the file SHALL fail with an error that names the method and the URL.

#### Scenario: Test sends an unmocked request
- **WHEN** a test calls `fetch` with a `POST` to `/api/unmocked` and no test double handles it
- **THEN** the call resolves with a non-2xx response from the test environment
- **AND** the check after the test throws an error that contains `POST` and the URL

#### Scenario: Reported request does not fail later tests
- **WHEN** the check has reported a request and no further request was made
- **THEN** the next check passes

#### Scenario: Stylesheet link is inserted
- **WHEN** a test inserts a `<link rel="stylesheet">` element into the document
- **THEN** no request is made and the test does not fail because of the link
