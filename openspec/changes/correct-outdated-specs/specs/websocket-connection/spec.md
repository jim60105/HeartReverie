# Spec Delta

## MODIFIED Requirements

### Requirement: WebSocket upgrade endpoint

The backend SHALL expose a WebSocket upgrade endpoint at `GET /api/ws` using Hono's `upgradeWebSocket()` helper. The endpoint SHALL upgrade the HTTP connection to a WebSocket connection. The endpoint SHALL NOT require authentication headers on the upgrade request itself — authentication is handled via the first WebSocket message.

#### Scenario: Successful WebSocket upgrade
- **WHEN** a client sends a GET request to `/api/ws` with appropriate WebSocket upgrade headers
- **THEN** the server SHALL upgrade the connection to a WebSocket and keep it open awaiting the authentication message

#### Scenario: Non-WebSocket request to upgrade endpoint
- **WHEN** a client sends a regular HTTP GET to `/api/ws` without WebSocket upgrade headers
- **THEN** the server SHALL return HTTP 404
