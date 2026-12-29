## MODIFIED Requirements

### Requirement: Plugin API routes

Backend modules MAY export a `registerRoutes(context)` function. The core SHALL call it with the application and the base path `/api/plugins/:name`, and requests to these routes SHALL pass the passphrase check. This allows plugins to expose custom HTTP endpoints (e.g., proxy to external services).

#### Scenario: Plugin routes are accessible at `/api/plugins/:name/custom-path`

- **GIVEN** a plugin exports a `registerRoutes` function that registers a handler at `/proxy/sd-models`
- **WHEN** a client sends a request to `GET /api/plugins/:name/proxy/sd-models` with a valid passphrase
- **THEN** the server SHALL route the request to the plugin's handler and return its response

#### Scenario: Plugin routes are protected by passphrase

- **GIVEN** a plugin has registered custom routes
- **WHEN** a client sends a request to a plugin route without a valid passphrase
- **THEN** the server SHALL respond with 401
