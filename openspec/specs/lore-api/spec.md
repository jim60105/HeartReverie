# Lore API Specification

## Purpose

REST API endpoints for lore passage CRUD operations.

## Requirements

### Requirement: List All Tags
The API SHALL provide an endpoint to retrieve all unique tags across all lore scopes. While discovering series/story scopes from the playground tree, the server SHALL ignore system-reserved directories (hidden dot-prefixed directories, underscore-prefixed directories, and the exact literals `lost+found`, `$RECYCLE.BIN`, `System Volume Information`, `.Spotlight-V100`, `.Trashes`, and `.fseventsd`) so non-story filesystem metadata directories are never treated as lore scopes.

#### Scenario: Retrieve all unique tags
- **WHEN** client sends GET request to `/api/lore/tags` with valid authentication
- **THEN** server returns 200 status with JSON array of unique tag strings from all lore passages

#### Scenario: Retrieve tags without authentication
- **WHEN** client sends GET request to `/api/lore/tags` without valid passphrase
- **THEN** server returns 401 status with RFC 9457 Problem Details format

#### Scenario: Skip reserved platform system directories during traversal
- **WHEN** the playground tree contains reserved directories such as `lost+found/`, `$RECYCLE.BIN/`, `System Volume Information/`, `.Spotlight-V100/`, `.Trashes/`, or `.fseventsd/` at series-discovery or story-discovery levels while handling `GET /api/lore/tags`
- **THEN** the server SHALL skip those directories and SHALL NOT include any tags from files reachable only through those reserved paths

### Requirement: List Passages in Scope
The API SHALL provide an endpoint to list lore passages within a specific scope with optional tag filtering.

#### Scenario: List passages in global scope
- **WHEN** client sends GET request to `/api/lore/global` with valid authentication
- **THEN** server returns 200 status with JSON array of passage metadata (filename, tags, priority, enabled, scope, directory)

#### Scenario: List passages filtered by tag
- **WHEN** client sends GET request to `/api/lore/global?tag=character` with valid authentication
- **THEN** server returns 200 status with JSON array containing only passages that have "character" tag

### Requirement: Read Specific Passage
The API SHALL provide an endpoint to retrieve a specific lore passage by scope and path.

#### Scenario: Read existing passage
- **WHEN** client sends GET request to `/api/lore/global/characters/alice.md` with valid authentication
- **THEN** server returns 200 status with JSON object containing `frontmatter` and `content` fields

#### Scenario: Read non-existent passage
- **WHEN** client sends GET request to `/api/lore/global/nonexistent.md` with valid authentication
- **THEN** server returns 404 status with RFC 9457 Problem Details format

### Requirement: Create or Update Passage
The API SHALL provide an endpoint to create new or update existing lore passages. Before persisting, it SHALL validate the body's `content` field with the same Vento SSTI whitelist (`validateTemplate()`) used by `PUT /api/templates`. A `content` value containing an expression outside that whitelist SHALL be rejected and the passage SHALL NOT be written to disk. Both write paths to the same on-disk `_lore/*.md` file SHALL enforce the identical whitelist.

#### Scenario: Create new passage
- **WHEN** client sends PUT request to `/api/lore/global/new-character.md` with valid JSON body containing `frontmatter` and a whitelist-safe `content` field
- **THEN** server creates the passage file and returns 201 status with success message

#### Scenario: Update existing passage
- **WHEN** client sends PUT request to `/api/lore/global/existing-character.md` with valid JSON body containing updated `frontmatter` and whitelist-safe `content`
- **THEN** server updates the passage file and returns 200 status with success message

#### Scenario: Reject passage body containing unsafe Vento expression
- **WHEN** client sends PUT request to `/api/lore/global/pwn.md` with a `content` field containing an expression outside the SSTI whitelist (e.g. `{{ Deno.env.toObject() |> JSON.stringify }}` or `{{ constructor.constructor }}`)
- **THEN** server SHALL return 422 status with a body listing the offending `expressions`
- **AND** the server SHALL NOT write the passage file to disk
- **AND** the rejected expressions SHALL include member access, function calls, `__`-prefixed identifiers, and arbitrary JavaScript

#### Scenario: Reject passage body using the same whitelist as the templates route
- **GIVEN** the same on-disk `_lore/*.md` file is writable through both `PUT /api/lore/{scope}/{path}` and `PUT /api/templates` with a `lore:` template path, and previously only the templates route enforced the whitelist
- **WHEN** a `content` value would be rejected by `PUT /api/templates` for a `lore:` template path
- **THEN** the identical `content` submitted to `PUT /api/lore/...` SHALL also be rejected, so neither route can be used to bypass the other's SSTI validation
- **AND** an attacker SHALL NOT be able to store an unsafe Vento body (e.g. `{{ Deno.env.toObject() |> JSON.stringify }}`) that later executes during prompt assembly

### Requirement: Delete Passage
The API SHALL provide an endpoint to remove lore passages.

#### Scenario: Delete existing passage
- **WHEN** client sends DELETE request to `/api/lore/global/unwanted-character.md` with valid authentication
- **THEN** server removes the passage file and returns 204 status with no content

#### Scenario: Delete non-existent passage
- **WHEN** client sends DELETE request to `/api/lore/global/nonexistent.md` with valid authentication
- **THEN** server returns 404 status with RFC 9457 Problem Details format

### Requirement: Path Security Validation
The API SHALL validate all path parameters to prevent path traversal attacks and restrict access to markdown files only.

#### Scenario: Attempt path traversal attack
- **WHEN** client sends GET request to `/api/lore/global/../../../etc/passwd` with valid authentication
- **THEN** server returns 400 status with RFC 9457 Problem Details indicating invalid path

#### Scenario: Access non-markdown file
- **WHEN** client sends GET request to `/api/lore/global/config.json` with valid authentication
- **THEN** server returns 400 status with RFC 9457 Problem Details indicating only markdown files are allowed

### Requirement: Scope Parameter Encoding
The API SHALL use explicit scope prefixes in route paths to unambiguously identify the target scope. Global scope routes SHALL use `/api/lore/global/...`, series scope routes SHALL use `/api/lore/series/:series/...`, and story scope routes SHALL use `/api/lore/story/:series/:story/...`. The backend SHALL resolve these route prefixes to co-located `_lore/` directories within the playground tree.

#### Scenario: Global scope routing
- **WHEN** client sends GET request to `/api/lore/global`
- **THEN** server maps to directory `playground/_lore/` and lists its passages

#### Scenario: Series scope routing
- **WHEN** client sends GET request to `/api/lore/series/my-series`
- **THEN** server maps to directory `playground/my-series/_lore/` and lists its passages

#### Scenario: Story scope routing
- **WHEN** client sends GET request to `/api/lore/story/my-series/my-story`
- **THEN** server maps to directory `playground/my-series/my-story/_lore/` and lists its passages

### Requirement: Authentication Required
All lore API endpoints SHALL require valid passphrase authentication using the same mechanism as existing API endpoints.

#### Scenario: Valid authentication header
- **WHEN** client sends request with valid `X-Passphrase` header
- **THEN** server processes the request normally

#### Scenario: Missing authentication header
- **WHEN** client sends request without `X-Passphrase` header
- **THEN** server returns 401 status with RFC 9457 Problem Details format

### Requirement: Error Response Format
The API SHALL return error responses in RFC 9457 Problem Details format for consistency with existing API endpoints.

#### Scenario: Validation error response
- **WHEN** server encounters invalid input data
- **THEN** server returns appropriate HTTP status code with JSON object containing `type`, `title`, `status`, and `detail` fields

#### Scenario: Server error response
- **WHEN** server encounters internal error during processing
- **THEN** server returns 500 status with RFC 9457 Problem Details format without exposing sensitive information

### Requirement: A directory is not a passage

When the path of a passage request names a directory, the server SHALL answer with a client error in RFC 9457 Problem Details format and SHALL leave the directory and its content unchanged.

#### Scenario: Read or delete a directory
- **WHEN** a client sends `GET` or `DELETE` to `/api/lore/global/folder.md` and `folder.md` is a directory, empty or not
- **THEN** the server SHALL return status 404
- **AND** the directory SHALL still exist

#### Scenario: Save over a directory
- **WHEN** a client sends a valid `PUT` to `/api/lore/global/folder.md` and `folder.md` is a directory
- **THEN** the server SHALL return status 409
