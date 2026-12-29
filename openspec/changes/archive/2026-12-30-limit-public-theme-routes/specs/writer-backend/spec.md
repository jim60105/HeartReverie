# Writer backend

## MODIFIED Requirements

### Requirement: Passphrase verification middleware

The writer backend SHALL mount a `verifyPassphrase` middleware on `/api/*`. Only `GET` and `HEAD` requests for `/api/themes` and `/api/themes/:id`, and `/api/ws`, SHALL answer without it; every other request below `/api/` SHALL pass it. It checks the `X-Passphrase` header against `process.env.PASSPHRASE` using `crypto.timingSafeEqual`. If `PASSPHRASE` is not set or empty, it SHALL return HTTP 503, and for a missing or incorrect header HTTP 401, both with an RFC 9457 Problem Details body.

#### Scenario: Middleware mounted before all API routes
- **WHEN** the server starts
- **THEN** the `verifyPassphrase` middleware SHALL be mounted for `/api/*` before every API route handler except those of the two theme routes and of the WebSocket
- **AND** these routes SHALL answer without it, the two theme routes also to a `HEAD` request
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

#### Scenario: Other requests below the path of the themes
- **WHEN** `PASSPHRASE` is set and a client sends, without the `X-Passphrase` header, a request below `/api/themes` that differs from the two theme routes in a method other than `GET` and `HEAD`, in a trailing slash or in the number of path segments, such as `POST /api/themes` or `GET /api/themes/<story>/config`
- **THEN** the server SHALL return HTTP 401, also when the path contains percent-encoded characters
- **AND** with a valid passphrase, `GET /api/themes/<story>/config` SHALL reach the route for the settings of a story in the series `themes`

### Requirement: Theme routes

The writer backend SHALL register `GET /api/themes` and `GET /api/themes/:id` in `writer/routes/themes.ts` via a `registerThemeRoutes(app, deps)` helper. It SHALL register them before the passphrase middleware, so these two routes are publicly accessible. The handlers SHALL read from an in-memory theme index populated at startup by `writer/lib/themes.ts`, which scans the directory configured by the `THEME_DIR` environment variable (default `./themes/`).

#### Scenario: Themes are readable without a passphrase
- **WHEN** a client requests `GET /api/themes`, or `GET /api/themes/:id` with the id of a loaded theme, without an `X-Passphrase` header
- **THEN** the server SHALL answer with HTTP 200

#### Scenario: THEME_DIR is loaded into config
- **WHEN** `writer/lib/config.ts` is imported
- **THEN** the exported config object SHALL contain a `THEME_DIR` field of type `string` defaulting to `./themes/` and SHALL NOT contain a `BACKGROUND_IMAGE` field

#### Scenario: Theme index is populated at startup
- **GIVEN** `THEME_DIR` points at a directory containing `default.toml`, `light.toml`, `dark.toml`
- **WHEN** the server has finished initialising
- **THEN** the in-memory theme index SHALL contain three entries keyed by id, and `GET /api/themes` SHALL return all three
