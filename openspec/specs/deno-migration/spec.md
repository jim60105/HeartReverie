# Deno Migration

## Purpose

Migration of the writer backend from Node.js to Deno 2.x runtime with Hono framework, Deno native APIs, and standard library modules.

## Requirements

### Requirement: Deno runtime
The writer backend SHALL run on Deno 2.x with explicit permission flags (`--allow-net`, `--allow-read`, `--allow-write`, `--allow-env`, `--allow-run`).

#### Scenario: Server startup on Deno
- **WHEN** the developer runs `deno run` with appropriate permissions
- **THEN** the server starts and accepts plain HTTP connections

### Requirement: Deno dependency management
All dependencies SHALL be managed via `deno.json` import map using `jsr:` or `npm:` specifiers. No `package.json` or `node_modules` directory.

#### Scenario: Clean dependency resolution
- **WHEN** the developer clones the repository and runs `deno run`
- **THEN** dependencies are resolved automatically without a separate install step

### Requirement: Hono web framework
The HTTP framework SHALL be Hono (`jsr:@hono/hono`) with middleware for security headers, rate limiting, JSON body parsing, and static file serving.

#### Scenario: Route registration
- **WHEN** the Hono app is created
- **THEN** all existing API endpoints are registered with identical paths, methods, and response contracts

### Requirement: Vento template engine compatibility
The Vento template engine SHALL be imported as `npm:ventojs` and function identically to the Node.js version.

#### Scenario: Template rendering
- **WHEN** `renderSystemPrompt()` renders a template with plugin variables
- **THEN** the output is identical to the Node.js version

### Requirement: Deno test migration
All tests SHALL be migrated to Deno's built-in test runner using `Deno.test()` and `@std/assert`.

#### Scenario: Test execution
- **WHEN** the developer runs `deno test`
- **THEN** all backend and frontend tests execute and pass

### Requirement: serve.sh update
The `scripts/serve.sh` script SHALL invoke `deno` instead of `node`, with appropriate permission flags. The script SHALL exec `deno run` directly (no `entrypoint.sh` delegation) and SHALL NOT contain any TLS / cert-generation logic.

#### Scenario: Script invocation
- **WHEN** the developer runs `./scripts/serve.sh`
- **THEN** the script checks for `deno` (not `node`), and execs `deno run` with `--allow-net --allow-read --allow-write --allow-env --allow-run`

#### Scenario: No cert handling in serve.sh

- **WHEN** `scripts/serve.sh` is examined
- **THEN** it SHALL NOT invoke `openssl`, SHALL NOT mention `CERT_FILE` / `KEY_FILE` / `HTTP_ONLY`, and SHALL NOT exec any `entrypoint.sh`
