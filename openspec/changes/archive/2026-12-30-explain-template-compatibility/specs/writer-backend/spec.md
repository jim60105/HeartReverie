# Spec Delta

## MODIFIED Requirements

### Requirement: Continue endpoint middleware and template policy

The continue route SHALL apply the existing `validateParams` middleware for path-traversal safety on `:series` and `:name` and a rate limit as strict as that of `POST /chat`, counted separately. It SHALL NOT pass a `template` field to `executeContinue()`: the prompt build SHALL always use the resolved `PROMPT_FILE` (or the default `system.md`), because Continue is invoked from the reading flow rather than the prompt-editor preview flow.

#### Scenario: Path traversal on continue is rejected

- **GIVEN** a request `POST /api/stories/..%2F..%2Fetc/chat/continue` (or any series / name that fails `validateParams`)
- **WHEN** the route receives the request
- **THEN** the existing `validateParams` middleware SHALL reject with HTTP 400 BEFORE `executeContinue()` is invoked, AND SHALL NOT touch the filesystem

#### Scenario: Rate limiter applies to continue

- **GIVEN** a client address that has used up its requests per minute for the continue route
- **WHEN** the client sends `POST /chat/continue`
- **THEN** the rate limiter middleware SHALL respond HTTP 429 BEFORE `executeContinue()` is invoked, identical to its behaviour on `POST /chat`

#### Scenario: Continue accepts any request body
- **WHEN** a client sends `POST /api/stories/:series/:name/chat/continue` with no body, `{}`, or arbitrary JSON
- **THEN** the server SHALL ignore the body and proceed with the continue, because no request fields are required

#### Scenario: Continue ignores template overrides
- **WHEN** a client sends a `template` field in the continue request body
- **THEN** the server SHALL ignore it and build the prompt from the resolved `PROMPT_FILE` (or the default `system.md`)
- **AND** the prompt-editor preview SHALL keep using `POST /api/stories/:series/:name/preview-prompt`, which accepts a `template` override

## ADDED Requirements

### Requirement: Authenticated mode and prompt notices

Authenticated clients SHALL be able to distinguish reader-only mode, restricted custom syntax, stored prompt selection and a container path override without receiving filesystem paths or prompt text in status metadata.

#### Scenario: Restricted reader
- **WHEN** an authenticated reader opens the app in reader-only mode
- **THEN** a persistent notice SHALL identify the restriction before any write attempt. Reading, exporting and allowed checks SHALL remain available and write denials SHALL remain in force on both transports

#### Scenario: Template state
- **WHEN** the reader loads or an editor saves or resets the system template
- **THEN** the notice SHALL distinguish custom, default fallback and unavailable source, signal any container remapping and identify the restricted expression policy for editable templates

#### Scenario: No access
- **WHEN** a caller requests status without a valid passphrase
- **THEN** the server SHALL answer 401 without disclosing status

### Requirement: Restricted template diagnostics

The editor and chat reader SHALL display rejected filter and variable diagnostics from existing template checks as plain text. Restricted constructs SHALL remain rejected. Optional missing names and spelling hints SHALL retain their nonblocking behavior.

#### Scenario: Forbidden filter or variable
- **WHEN** a custom system template uses an unsupported pipe filter, internal identifier or reserved global
- **THEN** lint, save, preview and chat SHALL identify the offending token and position without evaluating it. Chat SHALL report the same rejection over HTTP and WebSocket without contacting a provider

#### Scenario: Hint rather than refusal
- **WHEN** a permitted identifier is absent and meets the spelling-hint rules
- **THEN** the preview SHALL display the suggestion and keep the rendered result; valid guarded optional variables SHALL remain usable

#### Scenario: Correction
- **WHEN** a subsequent preview or chat succeeds
- **THEN** the previous rejection SHALL no longer be shown
