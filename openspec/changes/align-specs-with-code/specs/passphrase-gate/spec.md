# passphrase-gate

## MODIFIED Requirements

### Requirement: Passphrase verification middleware

The server SHALL implement a `verifyPassphrase` middleware that runs before the protected `/api/` route handlers and reads the passphrase from `process.env.PASSPHRASE`. When `PASSPHRASE` is unset or empty it SHALL refuse the request with HTTP 503. Otherwise it SHALL extract the passphrase from the `X-Passphrase` header, compare it with `crypto.timingSafeEqual`, and on a missing or non-matching value return HTTP 401 with a JSON error body without invoking downstream handlers.

#### Scenario: PASSPHRASE not configured
- **WHEN** `process.env.PASSPHRASE` is not set or is empty
- **THEN** the middleware SHALL return HTTP 503 with the `detail` `"Authentication not configured"` and SHALL NOT call `next()`

#### Scenario: Valid passphrase provided
- **WHEN** `PASSPHRASE` is set and the request includes an `X-Passphrase` header with a value matching the configured passphrase
- **THEN** the middleware SHALL call `next()` and allow the request to proceed

#### Scenario: Missing passphrase header
- **WHEN** `PASSPHRASE` is set and the request does not include an `X-Passphrase` header
- **THEN** the middleware SHALL return HTTP 401 with `{ "type": "about:blank", "title": "Unauthorized", "status": 401, "detail": "Invalid or missing passphrase" }`

#### Scenario: Incorrect passphrase
- **WHEN** `PASSPHRASE` is set and the `X-Passphrase` header value does not match the configured passphrase
- **THEN** the middleware SHALL return HTTP 401 with `{ "type": "about:blank", "title": "Unauthorized", "status": 401, "detail": "Invalid or missing passphrase" }`

#### Scenario: Timing-safe comparison
- **WHEN** the middleware compares the provided passphrase against the configured value
- **THEN** the comparison SHALL use `crypto.timingSafeEqual` with both values converted to Buffers of equal length to prevent timing side-channel attacks

### Requirement: Passphrase verify endpoint

The server SHALL expose `GET /api/auth/verify` as a lightweight endpoint for the frontend to test whether a passphrase is valid. This endpoint SHALL be subject to the same `verifyPassphrase` middleware as all other `/api/` routes. If the passphrase check passes, the endpoint SHALL return HTTP 200 with `{ "ok": true }`.

#### Scenario: Verify with valid passphrase
- **WHEN** a client sends `GET /api/auth/verify` with a valid `X-Passphrase` header
- **THEN** the server SHALL return HTTP 200 with `{ "ok": true }`

#### Scenario: Verify without passphrase when not configured
- **WHEN** `PASSPHRASE` is not configured and a client sends `GET /api/auth/verify`
- **THEN** the server SHALL return HTTP 503 (handled by the middleware before reaching the endpoint)

#### Scenario: Verify with invalid passphrase
- **WHEN** `PASSPHRASE` is configured and a client sends `GET /api/auth/verify` with an incorrect `X-Passphrase` header
- **THEN** the server SHALL return HTTP 401 (handled by the middleware before reaching the endpoint)

### Requirement: Frontend passphrase overlay

The frontend SHALL render a `PassphraseGate.vue` component wrapping the main application content and hiding it until a valid passphrase is provided. It SHALL use `v-if` to switch between overlay and app content based on `useAuth()` state. Submission SHALL send `GET /api/auth/verify` with the `X-Passphrase` header; HTTP 200 SHALL hide the overlay and initialise the main UI, while HTTP 401 SHALL show an error message and keep the overlay open. sessionStorage persistence SHALL be preserved.

#### Scenario: Page load with passphrase required
- **WHEN** the page loads and `sessionStorage` holds no passphrase, or one that the server refuses
- **THEN** the `PassphraseGate.vue` component SHALL render the passphrase overlay via `v-if` and the main application slot content SHALL NOT be rendered
- **AND** the overlay SHALL contain a text input for the passphrase and a submit button, and interaction with the main application SHALL be blocked until a valid passphrase is provided

#### Scenario: Page load without passphrase required
- **WHEN** the page loads and `GET /api/auth/verify` with the passphrase from `sessionStorage` returns HTTP 200
- **THEN** the `PassphraseGate.vue` component SHALL hide the overlay and render the main application content without any input of the user

#### Scenario: Successful passphrase entry
- **WHEN** the user enters a correct passphrase and submits
- **THEN** the `useAuth()` composable SHALL update its reactive `isAuthenticated` computed to `true`, the overlay SHALL be hidden via `v-if`, the passphrase SHALL be stored in `sessionStorage`, and the main application content SHALL render

#### Scenario: Failed passphrase entry
- **WHEN** the user enters an incorrect passphrase and submits
- **THEN** the overlay SHALL display an error message such as "密碼錯誤" and remain visible for retry

#### Scenario: Enter key submits passphrase
- **WHEN** the user presses Enter while the passphrase input is focused
- **THEN** the form's `@submit.prevent` handler SHALL trigger passphrase verification (same behavior as clicking the submit button)
