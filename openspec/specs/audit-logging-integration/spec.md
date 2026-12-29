## Purpose

Defines the integration points where the backend emits structured audit entries instead of ad-hoc console calls: LLM calls, file operations, template rendering, plugin hook dispatch, authentication, WebSocket lifecycle, and HTTP requests.

## Requirements

### Requirement: LLM request/response logging

The main log SHALL contain entries about generations with category `"llm"`: at `info` level the model, the duration and the length of the text of each completed generation, and at `debug` level also a summary of each request and the text. The text SHALL be the answer together with what handlers of `pre-write` put in front of it. The LLM log that `llm-interaction-log` describes SHALL contain the messages in full and the token counts.

#### Scenario: Info-level LLM logging
- **WHEN** a generation completes successfully
- **THEN** the logger SHALL emit an info entry with `model`, `latencyMs`, `contentLength`, `chapter`, `mode` and `transport`

#### Scenario: Debug-level LLM logging
- **WHEN** a generation runs and `LOG_LEVEL` is `debug`
- **THEN** the logger SHALL emit a debug entry with `messageCount`, `roleCounts` and the main parameters before the request, and a debug entry with the `content` when the generation has completed

#### Scenario: LLM error logging
- **WHEN** an LLM API call returns a non-OK HTTP status that ends the generation
- **THEN** the logger SHALL emit an error entry with `status`, `errorBody`, `model` and `latencyMs`

### Requirement: File operation logging

All file system operations performed by the backend (chapter writes, deletes and renames, story directory creation, prompt file saves, lore passage writes/deletes) SHALL be logged at `info` level with category `"file"`. Each entry SHALL include: operation type (`write`, `delete`, `rename`, `mkdir`), file path, and content length (for writes).

#### Scenario: Chapter write logged
- **WHEN** a new chapter file is written during chat execution
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "write", path: "...", bytes: N } }`

#### Scenario: Chapter delete logged
- **WHEN** the last chapter is deleted via the API, or a completed resend deletes the old chapter
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "delete", path: "..." } }`

#### Scenario: Lore passage write logged
- **WHEN** a lore passage is created or updated via the API
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "write", path: "...", bytes: N } }`

#### Scenario: Prompt file save logged
- **WHEN** the prompt template is saved via the API
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "write", path: "...", bytes: N } }`

#### Scenario: Chapter set aside or restored
- **WHEN** a resend sets the last chapter aside, or the server restores it
- **THEN** the logger SHALL emit an info entry with `{ category: "file", data: { op: "rename", path: "..." } }`

### Requirement: Template rendering logging

The rendering of the system prompt SHALL be logged with category `"template"`: at `info` level its latency, the number of variables and the number of messages, and at `debug` level also the path of the template and the names of the lore and plugin variables. The rendered text and the values of the variables SHALL NOT be part of these entries.

#### Scenario: Template render info logging
- **WHEN** a system prompt template is rendered
- **THEN** the logger SHALL emit an info entry with `latencyMs`, `variableCount` and `messageCount`

#### Scenario: Template render debug logging
- **WHEN** a template is rendered and `LOG_LEVEL` is `debug`
- **THEN** the logger SHALL also emit a debug entry with `templatePath`, which is `(override)` for a custom template, and `variableNames`

#### Scenario: Template error logging
- **WHEN** template rendering produces a Vento error
- **THEN** the logger SHALL emit an error entry with the message of the error and `templatePath`

### Requirement: Plugin hook dispatch logging

Every dispatch of a backend hook that has handlers SHALL be logged at `debug` level with category `"plugin"`. The entry SHALL include the stage, the number of serial and of parallel handlers, the dispatch phase, and the latency in milliseconds.

#### Scenario: Hook dispatch logged
- **WHEN** a backend hook with handlers is dispatched (e.g., `prompt-assembly`, `pre-write`, `post-response`)
- **THEN** the logger SHALL emit a debug entry with the data `{ stage, serialCount, parallelCount, dispatchPhase, latencyMs }`

### Requirement: Authentication logging

Authentication attempts SHALL be logged at `info` level with category `"auth"`. Successful attempts log source (HTTP/WebSocket). Failed attempts log source and are tagged at `warn` level.

#### Scenario: Successful auth logged
- **WHEN** a valid passphrase is provided via HTTP header or WebSocket first message
- **THEN** the logger SHALL emit an info entry with `{ category: "auth", data: { success: true, source: "http"|"ws" } }`

#### Scenario: Failed auth logged
- **WHEN** an invalid passphrase is provided
- **THEN** the logger SHALL emit a warn entry with `{ category: "auth", data: { success: false, source: "http"|"ws" } }`

### Requirement: WebSocket lifecycle logging

WebSocket connections SHALL be logged at `info` level with category `"ws"`. Events logged: connection established, authenticated, message received (type only), connection closed (code, reason), idle timeout.

#### Scenario: WebSocket connection logged
- **WHEN** a WebSocket connection is established
- **THEN** the logger SHALL emit an info entry with `{ category: "ws", data: { event: "connected" } }`

#### Scenario: WebSocket message logged
- **WHEN** a WebSocket message is received from the client
- **THEN** the logger SHALL emit a debug entry with `{ category: "ws", data: { event: "message", type: "chat:send"|... } }`

#### Scenario: WebSocket close logged
- **WHEN** a WebSocket connection is closed
- **THEN** the logger SHALL emit an info entry with `{ category: "ws", data: { event: "closed", code: N, reason: "..." } }`

### Requirement: HTTP request logging

Each request to `/api/` SHALL be logged with category `"http"` when it completes: at `info` level for a status below 400, and at `warn` level from there on. The entry SHALL include method, path, status code, and the latency in milliseconds, and SHALL NOT include the request body.

#### Scenario: HTTP request logged
- **WHEN** a request completes with status 200
- **THEN** the logger SHALL emit an info entry with the data `{ method, path, status, latencyMs }`

#### Scenario: Failed request logged
- **WHEN** a request completes with status 404
- **THEN** the logger SHALL emit a warn entry with the same fields

### Requirement: Replace existing console calls

All existing `console.log`, `console.error`, and `console.warn` calls in the `writer/` directory SHALL be replaced with equivalent structured logger calls using appropriate categories and levels.

#### Scenario: No bare console calls remain
- **WHEN** inspecting the `writer/` source directory (excluding test files)
- **THEN** no direct `console.log`, `console.error`, or `console.warn` calls SHALL exist; all logging SHALL go through the structured logger
