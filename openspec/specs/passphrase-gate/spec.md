# Passphrase Gate

## Purpose

Passphrase-based access control that protects the application behind a shared secret, with server-side middleware enforcement and a frontend unlock overlay. The passphrase is required: without one the server refuses the protected API routes.

## Requirements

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
- **THEN** the comparison SHALL use `crypto.timingSafeEqual` on two byte arrays of equal length to prevent timing side-channel attacks

### Requirement: Passphrase verify endpoint

The server SHALL expose `GET /api/auth/verify` as a lightweight endpoint for the frontend to test whether a passphrase is valid. This endpoint SHALL be subject to the same `verifyPassphrase` middleware as the other protected `/api/` routes. If the passphrase check passes, the endpoint SHALL return HTTP 200 with `{ "ok": true }`.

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

The frontend SHALL render a `PassphraseGate.vue` component wrapping the main application content and hiding it until a valid passphrase is provided. It SHALL use `v-if` to switch between overlay and app content based on `useAuth()` state. Submission SHALL send `GET /api/auth/verify` with the `X-Passphrase` header; HTTP 200 SHALL hide the overlay and initialise the main UI, while any other result SHALL show an error message and keep the overlay open. sessionStorage persistence SHALL be preserved.

#### Scenario: Page load with passphrase required
- **WHEN** the page loads and `sessionStorage` holds no passphrase, or one that the server refuses
- **THEN** the `PassphraseGate.vue` component SHALL render the passphrase overlay via `v-if` and the main application slot content SHALL NOT be rendered
- **AND** the overlay SHALL contain a password input and a submit button, and interaction with the main application SHALL be blocked until a valid passphrase is provided

#### Scenario: Page load without passphrase required
- **WHEN** the page loads and `GET /api/auth/verify` with the passphrase from `sessionStorage` returns HTTP 200
- **THEN** the `PassphraseGate.vue` component SHALL hide the overlay and render the main application content without any input of the user

#### Scenario: Successful passphrase entry
- **WHEN** the user enters a correct passphrase and submits
- **THEN** the `useAuth()` composable SHALL set its reactive `isAuthenticated` to `true`, the overlay SHALL be hidden via `v-if`, the passphrase SHALL be stored in `sessionStorage`, and the main application content SHALL render

#### Scenario: Failed passphrase entry
- **WHEN** the user enters an incorrect passphrase and submits, or `PASSPHRASE` is not configured and the server answers every passphrase with HTTP 503
- **THEN** the overlay SHALL display an error message such as "通行密語錯誤" and remain visible for retry

#### Scenario: Enter key submits passphrase
- **WHEN** the user presses Enter while the passphrase input is focused
- **THEN** the form's `@submit.prevent` handler SHALL trigger passphrase verification (same behavior as clicking the submit button)

### Requirement: Passphrase input form

The passphrase `<input>` and submit button SHALL be contained within a `<form>` element inside the `PassphraseGate.vue` component template. The form SHALL use Vue's `@submit.prevent` directive to prevent page navigation and trigger the verification logic. The existing submit behavior SHALL be preserved.

#### Scenario: Password field in form
- **WHEN** the `PassphraseGate.vue` component renders the overlay
- **THEN** the password input SHALL be contained within a `<form>` element with `@submit.prevent`, eliminating the browser DOM warning

#### Scenario: Form submission
- **WHEN** the user presses Enter in the password field or clicks the submit button
- **THEN** the form's `@submit.prevent` handler SHALL fire and the passphrase verification logic SHALL execute via the `useAuth()` composable

### Requirement: Passphrase header injection

All frontend modules that make API requests SHALL include the stored passphrase in the `X-Passphrase` header, obtained from a `getAuthHeaders()` function exported by the `useAuth()` composable. `getAuthHeaders()` SHALL derive its headers from the composable's reactive `passphrase` ref, and SHALL return an empty object when no passphrase is stored, so that the requests carry no such header.

#### Scenario: Fetch with stored passphrase
- **WHEN** a frontend component or composable makes a fetch request and a passphrase is stored in the `useAuth()` composable's reactive `passphrase` ref
- **THEN** the request SHALL include the `X-Passphrase` header with the stored passphrase value obtained from `getAuthHeaders()`

#### Scenario: Fetch without stored passphrase
- **WHEN** a frontend component or composable makes a fetch request and no passphrase is stored
- **THEN** `getAuthHeaders()` SHALL return an empty object and the request SHALL NOT include the `X-Passphrase` header

### Requirement: Passphrase not logged

The server SHALL NOT log the passphrase value in any console output, error messages, or debug logs. The passphrase environment variable SHALL be read but never echoed or included in error detail strings returned to clients.

#### Scenario: Server startup
- **WHEN** the server starts with `PASSPHRASE` configured
- **THEN** the server SHALL NOT log the passphrase value to the console

#### Scenario: Authentication failure response
- **WHEN** a request fails passphrase verification
- **THEN** the error response detail SHALL NOT include the expected or provided passphrase value

### Requirement: useAuth composable

The `useAuth()` composable SHALL manage authentication state with Vue's Composition API, exposing a reactive `passphrase` ref synchronised with `sessionStorage`, an `isAuthenticated` ref that is `true` when the passphrase has been verified, a `getAuthHeaders()` function, and a `verify(passphrase?: string): Promise<boolean>` method that calls `GET /api/auth/verify` and updates internal state on success. It SHALL use a shared singleton pattern so all components access the same reactive auth state.

#### Scenario: Composable provides reactive passphrase
- **WHEN** `useAuth()` is called from multiple components
- **THEN** all components SHALL share the same reactive `passphrase` ref and `isAuthenticated` ref, ensuring consistent auth state across the application

#### Scenario: sessionStorage restoration on page load
- **WHEN** the page loads and `sessionStorage` contains a previously stored passphrase
- **THEN** the `useAuth()` composable SHALL initialize its `passphrase` ref from `sessionStorage`
- **AND** `PassphraseGate.vue` SHALL verify it by calling `verify()` when it mounts

#### Scenario: getAuthHeaders returns reactive headers
- **WHEN** the `passphrase` ref changes from empty to a valid value
- **THEN** subsequent calls to `getAuthHeaders()` SHALL return `{ 'X-Passphrase': '<the passphrase>' }`
- **AND** with a passphrase set the function SHALL return `{ 'X-Passphrase': passphrase }`, and with no passphrase set it SHALL return an empty object
