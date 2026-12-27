# Spec Delta

## MODIFIED Requirements

### Requirement: WebSocket upgrade endpoint

The backend SHALL expose a WebSocket upgrade endpoint at `GET /api/ws` using Hono's `upgradeWebSocket()` helper. The endpoint SHALL upgrade the HTTP connection to a WebSocket connection. The endpoint SHALL NOT require authentication headers on the upgrade request itself — authentication is handled via the first WebSocket message.

#### Scenario: Successful WebSocket upgrade
- **WHEN** a client sends a GET request to `/api/ws` with appropriate WebSocket upgrade headers
- **THEN** the server SHALL upgrade the connection to a WebSocket and keep it open awaiting the authentication message

#### Scenario: Non-WebSocket request to upgrade endpoint
- **WHEN** a client sends a regular HTTP GET to `/api/ws` without WebSocket upgrade headers
- **THEN** the server SHALL return HTTP 426 Upgrade Required

### Requirement: First-message authentication

The first message on a new connection MUST be `{ type: "auth", passphrase: string }`; any other type is a protocol violation: the server SHALL respond `{ type: "error", detail: "Not authenticated" }` and close the connection with code 4001. Passphrases SHALL be compared in constant time (`timingSafeEqual`): success replies `{ type: "auth:ok" }` and marks the connection authenticated; failure replies `{ type: "auth:error", detail: string }` and closes with code 4001.

#### Scenario: Valid passphrase authenticates connection
- **WHEN** the client sends `{ type: "auth", passphrase: "correct-passphrase" }` as its first message
- **THEN** the server SHALL respond with `{ type: "auth:ok" }` and the connection SHALL be marked as authenticated

#### Scenario: Invalid passphrase closes connection
- **WHEN** the client sends `{ type: "auth", passphrase: "wrong-passphrase" }` as its first message
- **THEN** the server SHALL respond with `{ type: "auth:error", detail: "Invalid passphrase" }` and close the connection with code 4001

#### Scenario: Non-auth message before authentication closes the socket
- **WHEN** the client sends `{ type: "chat:send", ... }` (or any non-`auth` type) before sending an auth message
- **THEN** the server SHALL respond with `{ type: "error", detail: "Not authenticated" }`, SHALL NOT process the message, **and SHALL close the connection with code 4001**
- **AND** a first frame delivered as an `ArrayBuffer` (or any other non-string binary payload) SHALL be treated as a protocol violation and closed with code 1003 before any size measurement, so no binary auth attempt is parsed
