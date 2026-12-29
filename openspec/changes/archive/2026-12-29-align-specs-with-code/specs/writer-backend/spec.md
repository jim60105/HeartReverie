# writer-backend

## MODIFIED Requirements

### Requirement: Passphrase verification middleware

The writer backend SHALL mount a `verifyPassphrase` middleware on all `/api/` routes except `/api/themes`, `/api/themes/:id` and `/api/ws`. It checks the `X-Passphrase` header against `process.env.PASSPHRASE` using `crypto.timingSafeEqual`. If `PASSPHRASE` is not set or empty, it SHALL return HTTP 503, and for a missing or incorrect header HTTP 401, both with an RFC 9457 Problem Details body.

#### Scenario: Middleware mounted before all API routes
- **WHEN** the server starts
- **THEN** the `verifyPassphrase` middleware SHALL be mounted for `/api/*` before every API route handler except the one of the WebSocket
- **AND** requests for themes and the upgrade request of the WebSocket SHALL pass without it
- **AND** the WebSocket SHALL check the passphrase in its first message, and refuse every passphrase while `PASSPHRASE` is not set

#### Scenario: PASSPHRASE not set returns 503
- **WHEN** a client sends a request to a protected route and the `PASSPHRASE` environment variable is not set
- **THEN** the server SHALL return HTTP 503 with a Problem Details body whose `detail` is `"Authentication not configured"`

#### Scenario: Valid passphrase proceeds
- **WHEN** a client sends a request with a valid `X-Passphrase` header matching `process.env.PASSPHRASE`
- **THEN** the middleware SHALL call `next()` and allow the request to proceed

#### Scenario: Invalid passphrase returns 401
- **WHEN** a client sends a request with an incorrect or missing `X-Passphrase` header and `PASSPHRASE` is set
- **THEN** the middleware SHALL return HTTP 401

### Requirement: Auth verify endpoint

The writer backend SHALL expose `GET /api/auth/verify` that returns `{ "ok": true }` with HTTP 200 when the passphrase is valid. The endpoint is protected by the same `verifyPassphrase` middleware as the other protected API routes.

#### Scenario: Verify endpoint success
- **WHEN** a client sends `GET /api/auth/verify` with a valid passphrase
- **THEN** the server SHALL return HTTP 200 with `{ "ok": true }`

### Requirement: Chapter count cap
The server SHALL limit the number of chapter files loaded into the chat prompt context to prevent memory exhaustion. When constructing the messages array for the LLM API, the server SHALL load at most the 200 most recent chapters. The number SHALL be a constant and not configurable. Older chapters beyond the cap SHALL be excluded from the prompt.

#### Scenario: Chapters within cap
- **WHEN** a story has 150 chapters
- **THEN** all 150 chapters SHALL be included in the prompt context

#### Scenario: Chapters exceed cap
- **WHEN** a story has 230 chapters
- **THEN** only the 200 most recent chapters SHALL be included in the prompt context, and the earliest 30 SHALL be excluded
