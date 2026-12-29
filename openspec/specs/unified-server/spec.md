# Unified Server

## Purpose

Root serve script that starts the unified writer backend serving both the frontend and API on plain HTTP.

## Requirements

### Requirement: Server initialization

The writer backend SHALL be a Bun application using the Hono framework with ESM modules. It SHALL serve the built frontend in `reader-dist/` at `/` via `serveStatic()`, and SHALL listen on plain HTTP on the port from the `PORT` environment variable, defaulting to `8080`. An SPA fallback SHALL serve `index.html` for any GET request not matched by API, plugin or asset routes, the legacy `/js/` route, or existing static files.

#### Scenario: Server starts and serves static frontend
- **WHEN** the server process is started via `bun run start`
- **THEN** the server SHALL listen on plain HTTP with no `cert`/`key` options and serve files from `reader-dist/` at the root path `/`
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
- **WHEN** a client sends a GET request to `/favicon.ico` and the file exists in `reader-dist/`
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

### Requirement: Configuration

The server SHALL be configurable via environment variables: `PORT`, `LLM_MODEL`, `LLM_API_BASE_URL`, `LLM_API_MODE`, optional `LLM_API_KEY`, `PASSPHRASE`, and the `LLM_*` sampling parameters, which SHALL override the default generation values. A non-empty `LLM_API_KEY` SHALL be sent in the upstream `Authorization` header; when unset or empty, upstream requests SHALL omit that header. The removed `LLM_API_URL` variable SHALL NOT be used; a non-blank value SHALL stop startup with an error.

#### Scenario: LLM API key is sent upstream
- **WHEN** `LLM_API_KEY` is set to a non-empty value
- **THEN** upstream LLM requests SHALL include it in the `Authorization` header

#### Scenario: Base URL carries no transport suffix
- **WHEN** `LLM_API_BASE_URL` is set
- **THEN** its value SHALL be treated as the OpenAI-compatible API base URL (without a `/responses` or `/chat/completions` suffix) and the engine SHALL append the transport path per the `llm-api-transport` capability

#### Scenario: Transport mode selection
- **WHEN** `LLM_API_MODE` is unset
- **THEN** the server SHALL default to `auto`, and it SHALL accept `auto`, `responses`, or `chat-completions` as explicit values

#### Scenario: Removed LLM_API_URL variable stops startup
- **WHEN** an operator sets the removed `LLM_API_URL` variable to a non-blank value
- **THEN** the server SHALL NOT use it and SHALL stop startup with an error per the `llm-api-transport` capability

#### Scenario: LLM sampling parameter overrides
- **WHEN** any of `LLM_TEMPERATURE`, `LLM_FREQUENCY_PENALTY`, `LLM_PRESENCE_PENALTY`, `LLM_TOP_K`, `LLM_TOP_P`, `LLM_REPETITION_PENALTY`, `LLM_MIN_P`, or `LLM_TOP_A` is set
- **THEN** that variable SHALL override the corresponding default generation parameter

#### Scenario: Custom port configuration
- **WHEN** the `PORT` environment variable is set
- **THEN** the server SHALL listen on the specified port

#### Scenario: Default port

- **WHEN** the `PORT` environment variable is not set
- **THEN** the server SHALL listen on port `8080`

#### Scenario: Default model configuration
- **WHEN** `LLM_MODEL` is not set
- **THEN** the server SHALL use `deepseek/deepseek-v4-pro` as the default model

#### Scenario: Missing API key warning
- **WHEN** `LLM_API_KEY` is not set and the server starts
- **THEN** the server SHALL log a warning that the `Authorization` header is omitted for upstream requests, and that `LLM_API_BASE_URL` must point to a keyless provider (e.g. Ollama, vLLM, LM Studio); cloud providers (e.g. OpenRouter) reject unauthenticated requests with 401/403, which pass through to the client

#### Scenario: PASSPHRASE configured
- **WHEN** `PASSPHRASE` is set in the environment or `.env` file
- **THEN** the server SHALL require a matching `X-Passphrase` header for every `/api/` route except the themes and the WebSocket

#### Scenario: PASSPHRASE not configured
- **WHEN** `PASSPHRASE` is not set or empty
- **THEN** the server SHALL start, and the protected routes SHALL answer with HTTP 503

#### Scenario: Default LLM API URL
- **WHEN** `LLM_API_BASE_URL` and `LLM_API_MODE` are not set and no fallback is cached for the model
- **THEN** the server SHALL send the first upstream request of a `write-new-chapter` generation to `https://openrouter.ai/api/v1/responses` and any fallback request to `https://openrouter.ai/api/v1/chat/completions`

#### Scenario: Custom LLM API URL
- **WHEN** `LLM_API_BASE_URL` is `http://127.0.0.1:11434/v1` and `LLM_API_MODE` is `chat-completions`
- **THEN** the server SHALL send LLM requests to `http://127.0.0.1:11434/v1/chat/completions`

#### Scenario: LLM sampling parameter defaults
- **WHEN** no `LLM_*` sampling parameter env vars are set
- **THEN** the server SHALL use the built-in defaults: temperature=0.7, frequency_penalty=0, presence_penalty=1.5, top_k=20, top_p=0.8, repetition_penalty=1, min_p=0, top_a=1

#### Scenario: HTTP_ONLY / CERT_FILE / KEY_FILE are no longer recognised

- **WHEN** an operator sets `HTTP_ONLY`, `CERT_FILE`, or `KEY_FILE` in the environment
- **THEN** the server SHALL ignore those variables (they are not read anywhere) and SHALL listen on plain HTTP regardless

### Requirement: Start script follows its own checkout

`scripts/serve.sh` SHALL start the checkout that contains the script, whatever the name and location of that checkout. `PORT`, `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` from the calling environment SHALL win over the defaults of the script, and a port argument SHALL win over `PORT`.

#### Scenario: Checkout in another location
- **WHEN** the script runs from a checkout outside `~/repos/HeartReverie` and none of the variables is set
- **THEN** the server SHALL start in that checkout with its `playground/` and `reader-dist/`
- **AND** the plugin directory SHALL be `HeartReverie_Plugins` beside the checkout

#### Scenario: Caller chooses the directories
- **WHEN** `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` are set in the calling environment
- **THEN** the server SHALL receive these values unchanged

#### Scenario: Port argument and variable
- **WHEN** `PORT` is set in the calling environment and the script gets another port as its argument
- **THEN** the server SHALL listen on the port of the argument

#### Scenario: Invalid port
- **WHEN** the resulting port is not a number from 1 to 65535
- **THEN** the script SHALL exit non-zero before it starts the server
