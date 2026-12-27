# Spec Delta

## MODIFIED Requirements

### Requirement: Server initialization

The writer backend SHALL be a Bun application using the Hono framework with ESM modules. It SHALL serve `reader/` (or `reader-dist/` for built output) as static files at `/` via `serveStatic()`, and SHALL listen on plain HTTP through the runtime adapter. The port SHALL come from `PORT` in the process environment, defaulting to `8080`. An SPA fallback SHALL serve `index.html` for any GET request not matched by API routes, plugin routes, asset routes, the legacy `/js/` route, or existing static files.

#### Scenario: Server starts and serves static frontend
- **WHEN** the server process is started via `bun run start`
- **THEN** the server SHALL listen on plain HTTP with no `cert`/`key` options and serve files from the reader directory at the root path `/`
- **AND** static files SHALL be served `via Hono's` `serveStatic()` middleware

#### Scenario: API routes are mounted
- **WHEN** the server starts
- **THEN** all `/api/` routes SHALL be available as Hono route handlers alongside the static file serving

#### Scenario: Dotfiles are denied
- **WHEN** a client requests a path that resolves to a dotfile (e.g., `/.env`, `/.gitignore`)
- **THEN** the server SHALL return HTTP 403 and SHALL NOT serve the file contents

#### Scenario: SPA fallback serves index.html for frontend routes
- **WHEN** a client sends a GET request to a path like `/my-series/my-story/chapter/3` that does not match any API route, plugin route, asset file, or static file
- **THEN** the server SHALL respond with the contents of `index.html` and `Content-Type: text/html` so Vue Router can handle the route client-side
- **AND** this SPA fallback SHALL enable Vue Router's `HTML5` history mode on page refresh and direct URL access

#### Scenario: SPA fallback does not affect API routes
- **WHEN** a client sends a GET request to `/api/stories`
- **THEN** the request SHALL be handled by the API route handler, NOT the SPA fallback

#### Scenario: SPA fallback does not affect plugin routes
- **WHEN** a client sends a GET request to `/plugins/status/frontend.js`
- **THEN** the request SHALL be handled by the plugin route handler, NOT the SPA fallback

#### Scenario: SPA fallback does not affect existing static files
- **WHEN** a client sends a GET request to `/favicon.ico` and the file exists in the reader directory
- **THEN** the `serveStatic` middleware SHALL serve the file directly, NOT the SPA fallback

#### Scenario: Default port is 8080

- **WHEN** the `PORT` environment variable is not set
- **THEN** the server SHALL listen on port `8080`

### Requirement: Process management

The `scripts/serve.sh` script SHALL start the writer backend with Bun. It SHALL exit non-zero with an instruction when the `bun` command or the installed packages are missing. The script SHALL NOT generate TLS certificates and SHALL NOT delegate to any `entrypoint.sh`.

#### Scenario: Start the unified server
- **WHEN** `scripts/serve.sh` is executed
- **THEN** the script SHALL `exec` Bun on `writer/server.ts`, and the server SHALL serve both the static frontend at `/` and the API at `/api/`

#### Scenario: Server shutdown
- **WHEN** the `scripts/serve.sh` process is terminated (e.g., Ctrl+C)
- **THEN** the Bun process SHALL be cleanly stopped

#### Scenario: No cert generation

- **WHEN** `scripts/serve.sh` is executed
- **THEN** the script SHALL NOT invoke `openssl` and SHALL NOT create a `.certs/` directory or write any certificate or private-key files
