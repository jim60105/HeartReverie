# openrouter-app-attribution Specification

## Purpose

Define how the HeartReverie server attributes itself to OpenRouter (and any other upstream LLM provider that honours the same headers) by attaching three hard-coded HTTP headers — `HTTP-Referer`, `X-OpenRouter-Title`, and `X-OpenRouter-Categories` — to every outbound chat completion request. The capability also pins these values to a single source-of-truth constant so that forks can re-attribute by editing one file rather than chasing multiple configuration surfaces.

## Requirements

### Requirement: Hard-coded attribution headers attached to LLM requests

The server SHALL attach exactly three OpenRouter app-attribution headers — `HTTP-Referer`, `X-OpenRouter-Title`, and `X-OpenRouter-Categories` — to every outbound chat completion request, sourced from a single frozen constant that SHALL NOT be runtime-configurable via environment variables, story `_config.json`, the HTTP API, prompt vars, or frontend UI. They SHALL be sent regardless of `LLM_API_BASE_URL` and transport, alongside `Content-Type` plus `Authorization` when `LLM_API_KEY` is set.

#### Scenario: Default chat request carries all three attribution headers

- **WHEN** the server dispatches a chat completion request to the configured `LLM_API_BASE_URL`
- **THEN** the upstream `fetch` request SHALL include `HTTP-Referer: https://github.com/jim60105/HeartReverie`, `X-OpenRouter-Title: HeartReverie`, and `X-OpenRouter-Categories: roleplay,creative-writing`
- **AND** these SHALL sit alongside `Content-Type` and, when `LLM_API_KEY` is set, an `Authorization` header
- **AND** the headers SHALL be passed to the upstream `fetch()` `init.headers` on every transport attempt

#### Scenario: Title header is plain ASCII

- **WHEN** the `X-OpenRouter-Title` wire value is inspected
- **THEN** it SHALL be the plain-ASCII string `HeartReverie`, intentionally omitting the project name's CJK suffix because OpenRouter's rankings UI does not render non-Latin-1 or percent-encoded titles legibly

#### Scenario: Attribution constant is frozen

- **WHEN** the attribution constant is defined in source
- **THEN** it SHALL be a frozen object (e.g. via `Object.freeze` or `as const` plus `Readonly<Record<string, string>>`) so accidental runtime mutation is not possible

#### Scenario: Headers attached even when LLM_API_URL is non-OpenRouter

- **WHEN** `LLM_API_BASE_URL` is set to a non-OpenRouter endpoint (for example, a self-hosted vLLM URL) and a chat completion request is dispatched
- **THEN** the upstream `fetch` request SHALL still include all three attribution headers with their hard-coded values (the server SHALL NOT inspect the URL)

#### Scenario: Headers attached when LLM_API_KEY is unset

- **WHEN** `LLM_API_KEY` is unset or empty and a chat completion request is dispatched
- **THEN** the upstream `fetch` request SHALL include the three attribution headers and SHALL NOT include an `Authorization` header

#### Scenario: Headers identical across stories and requests

- **WHEN** chat requests are dispatched for two different stories (or the same story twice in a row)
- **THEN** every upstream `fetch` request SHALL carry exactly the same three attribution header values; per-story or per-request divergence SHALL NOT occur

#### Scenario: Per-story config cannot override attribution

- **GIVEN** a story's `_config.json` contains a key such as `appReferer`, `attribution`, `httpReferer`, or any similarly named field
- **WHEN** a chat request targets that story
- **THEN** the field SHALL be ignored by the existing `_config.json` whitelist, and the upstream `fetch` request SHALL still carry the three hard-coded attribution headers unchanged

#### Scenario: No attribution-related env vars exist

- **WHEN** an operator or developer searches the codebase or documentation for env vars matching `LLM_APP_*`
- **THEN** none SHALL exist; the `AGENTS.md` env-vars table SHALL NOT list any attribution-related variable, and `writer/lib/config.ts` SHALL NOT read any such variable

#### Scenario: Attribution headers absent from prompt template variables

- **WHEN** the server collects template variables for prompt rendering
- **THEN** the variable namespace SHALL NOT include any `app_referer`, `app_title`, `app_categories`, or similarly named entries

### Requirement: Attribution headers documented for forks

`AGENTS.md` SHALL document that the three OpenRouter app-attribution headers are sent on every chat request and SHALL identify the source-code constant (its name and file path) where the values live. The documentation SHALL state that forks intending to attribute their usage separately from the canonical HeartReverie deployment MUST edit that constant in source.

#### Scenario: AGENTS.md identifies the attribution constant

- **WHEN** a contributor reads `AGENTS.md`
- **THEN** the document SHALL contain a section (or paragraph) that names the constant (`LLM_APP_ATTRIBUTION_HEADERS`) and its file location (`writer/lib/chat-llm-fetch.ts`), lists the three headers and their default values, and instructs forks to edit the constant if they want different attribution
