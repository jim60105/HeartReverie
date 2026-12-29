# theme-system

## MODIFIED Requirements

### Requirement: Theme list endpoint

The server SHALL expose `GET /api/themes` returning a JSON array `[{ "id": string, "label": string }, ...]` of every successfully loaded theme, without requiring authentication. The order SHALL be deterministic: `default` first, then other built-in themes (`light`, `dark`) alphabetically by `id`, then custom themes alphabetically by `id`. The built-in ID set SHALL be a constant in the theme module, and "built-in" SHALL be defined solely by id membership, not by file provenance.

#### Scenario: Lists themes in priority order with default first

- **GIVEN** the server has loaded themes with ids `default`, `light`, `dark`
- **WHEN** a client sends `GET /api/themes`
- **THEN** the response SHALL be HTTP 200 with the array ordered as: `default`, `dark`, `light`
- **AND** the built-in theme set SHALL be constant `{default, light, dark}`

#### Scenario: Custom themes appear after built-in themes

- **GIVEN** the server has loaded themes with ids `default`, `light`, `dark`, `cyberpunk`, `autumn`
- **WHEN** a client sends `GET /api/themes`
- **THEN** the response SHALL be HTTP 200 with the array ordered as: `default`, `dark`, `light`, `autumn`, `cyberpunk`

#### Scenario: Built-in themes remain before custom when default is absent

- **GIVEN** the server has loaded themes with ids `light`, `dark`, `autumn`
- **WHEN** a client sends `GET /api/themes`
- **THEN** the response SHALL be ordered as: `dark`, `light`, `autumn`

#### Scenario: Only custom themes present (no built-in)

- **GIVEN** the theme directory contains only `cyberpunk.toml` and `autumn.toml` (no `default`, `light`, or `dark`)
- **WHEN** a client sends `GET /api/themes`
- **THEN** the response SHALL be HTTP 200 with the array ordered alphabetically: `autumn`, `cyberpunk`

#### Scenario: Endpoint is publicly accessible

- **WHEN** a client sends `GET /api/themes` without an `X-Passphrase` header
- **THEN** the server SHALL respond with HTTP 200 (not 401)
- **AND** the SPA SHALL therefore be able to render the theme dropdown before the user enters the passphrase

#### Scenario: Empty index returns empty array

- **GIVEN** the theme directory is empty
- **WHEN** a client sends `GET /api/themes`
- **THEN** the response SHALL be HTTP 200 with body `[]`
