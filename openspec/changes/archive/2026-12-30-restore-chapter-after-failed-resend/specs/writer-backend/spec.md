# Writer backend

## ADDED Requirements

### Requirement: Chat resend endpoint

The server SHALL expose `POST /api/stories/:series/:name/chat/resend`. It SHALL accept the same body as `POST /api/stories/:series/:name/chat` and answer with the same results and errors. The generated text SHALL replace the last chapter, as the requirements of `chapter-editing` about resends describe.

#### Scenario: Successful resend
- **WHEN** a client sends `{ "message": "retry" }` to the endpoint for a story with two chapters and the generation completes
- **THEN** the server SHALL return HTTP 200 with the `chapter` 2 and its new content

#### Scenario: Provider returns no text
- **WHEN** the provider ends the response without any text
- **THEN** the server SHALL return HTTP 502, and both chapters SHALL have their old content

#### Scenario: Invalid message
- **WHEN** `message` is missing, empty or not a string
- **THEN** the server SHALL return HTTP 400 and change no file

## MODIFIED Requirements

### Requirement: Rate limiting

The server SHALL limit the requests per minute and client address with fixed-window counters: 300 on all `/api` routes except `/api/ws`; 30 on `/api/auth/verify`, on `/chat`, `/chat/resend` and `/chat/continue` below `/api/stories/:series/:name`, and on `/api/plugins/:pluginName/run-prompt`; 60 on `/api/stories/:series/:name/preview-prompt`. A request SHALL count for every limit that matches its path, and an exceeded limit SHALL return HTTP 429 with a Problem Details body.

#### Scenario: Global rate limit enforced
- **WHEN** a client exceeds 300 requests per minute to `/api` routes
- **THEN** the server SHALL return HTTP 429 with a Problem Details error

#### Scenario: Auth verify rate limit enforced
- **WHEN** a client exceeds 30 requests per minute to `/api/auth/verify`
- **THEN** the server SHALL return HTTP 429 before the global limit is reached

#### Scenario: Chat endpoint rate limit enforced
- **WHEN** a client exceeds 30 requests per minute to the chat endpoint or to the resend endpoint
- **THEN** the server SHALL return HTTP 429 before the global limit is reached

#### Scenario: Preview prompt rate limit enforced
- **WHEN** a client exceeds 60 requests per minute to the preview-prompt endpoint
- **THEN** the server SHALL return HTTP 429 before the global limit is reached

#### Scenario: Normal usage within limits
- **WHEN** a client sends requests within the configured rate limits (including rapid page loads, polling fallback at 3-second intervals, and batch chapter loading)
- **THEN** all requests SHALL be processed normally without throttling

### Requirement: Request cancellation via AbortSignal

The upstream `fetch` call SHALL accept an optional `signal: AbortSignal` forwarded directly to `fetch()`. Aborts SHALL be discriminated by inspecting `signal?.aborted === true` rather than the thrown error's class or `name`, so the abort branch (close chapter file, log, throw `ChatAbortError`) runs for any reason value. The HTTP route SHALL pass `c.req.raw.signal` and the WebSocket route a per-request `AbortController.signal`.

#### Scenario: Abort during initial fetch resolution returns 499 (HTTP)

- **GIVEN** an HTTP `POST /api/stories/:series/:name/chat` request whose underlying TCP connection is closed by the client before the upstream `fetch()` resolves
- **WHEN** the request signal (`c.req.raw.signal`) is aborted by the runtime
- **THEN** `executeChat()` SHALL throw `ChatAbortError`, the route handler SHALL respond with HTTP 499 (Client Closed Request) and an RFC 9457 Problem Details body, SHALL NOT respond with HTTP 502, and SHALL NOT have created any chapter file on disk (chapter file is opened only after upstream fetch validates)

#### Scenario: Abort during streaming preserves partial chapter

- **GIVEN** a request to `POST /api/stories/:series/:name/chat` that has streamed N content deltas to the chapter file
- **WHEN** the request signal is aborted while `await reader.read()` is pending in the SSE loop
- **THEN** `executeChat()` SHALL throw `ChatAbortError`, the chapter file SHALL retain the leading user-message block plus exactly the N deltas already written, and the LLM interaction log SHALL include one entry with `aborted: true`
