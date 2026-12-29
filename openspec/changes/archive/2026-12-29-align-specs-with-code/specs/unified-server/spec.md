# unified-server

## MODIFIED Requirements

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
