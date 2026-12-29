# per-story-llm-config

## MODIFIED Requirements

### Requirement: Authenticated REST API for per-story config

The backend SHALL expose `GET /api/:series/:name/config`, which returns the story's current overrides as a JSON object (`{}` if the file is absent), and `PUT /api/:series/:name/config`, which validates a JSON body and persists the normalised result. Both routes SHALL require the `X-Passphrase` header via the existing auth middleware and SHALL resolve `:series` / `:name` through the existing `safePath()` helper against traversal. Error responses SHALL follow RFC 9457 Problem Details format.

#### Scenario: Config routes share global middleware and leave public config alone

- **WHEN** any per-story config route handles a request
- **THEN** it SHALL be subject to the existing global rate limiter
- **AND** the public route `GET /api/themes/:id`, which serves `backgroundImage`, SHALL NOT be affected by these routes

#### Scenario: GET returns empty object for a story with no config file
- **GIVEN** an existing story with no `_config.json`
- **WHEN** an authenticated client issues `GET /api/:series/:name/config`
- **THEN** the response SHALL be HTTP 200 with body `{}`

#### Scenario: GET returns stored overrides
- **GIVEN** a story's `_config.json` contains `{ "temperature": 0.7 }`
- **WHEN** an authenticated client issues `GET /api/:series/:name/config`
- **THEN** the response SHALL be HTTP 200 with body `{ "temperature": 0.7 }`

#### Scenario: PUT persists validated overrides
- **WHEN** an authenticated client issues `PUT /api/:series/:name/config` with body `{ "temperature": 0.9, "topK": 5 }`
- **THEN** the server SHALL write `{ "temperature": 0.9, "topK": 5 }` to `playground/<series>/<story>/_config.json` and respond HTTP 200 with the persisted object

#### Scenario: PUT with empty object clears overrides
- **GIVEN** a story's `_config.json` currently contains `{ "temperature": 0.9 }`
- **WHEN** an authenticated client issues `PUT /api/:series/:name/config` with body `{}`
- **THEN** the persisted file SHALL contain `{}` and subsequent chat requests SHALL use env defaults for every parameter

#### Scenario: Unauthenticated request is rejected
- **WHEN** `PASSPHRASE` is set and a client issues `GET /api/:series/:name/config` without a valid `X-Passphrase` header
- **THEN** the server SHALL respond HTTP 401 with an RFC 9457 Problem Details body

#### Scenario: Path traversal is rejected
- **WHEN** an authenticated client issues `PUT /api/..%2F..%2Fetc/x/config` (or a param that, once decoded, contains a path separator, or `..` beside other characters)
- **THEN** the server SHALL respond HTTP 400 and SHALL NOT write any file

#### Scenario: PUT for a non-existent story returns 404
- **GIVEN** no directory exists at `playground/<series>/<story>/` (the `:series`/`:name` combination passes `safePath()` but the story has never been created)
- **WHEN** an authenticated client issues `PUT /api/:series/:name/config` with any body
- **THEN** the server SHALL respond with HTTP 404 and an RFC 9457 Problem Details body and SHALL NOT create the story directory or any `_config.json` file
