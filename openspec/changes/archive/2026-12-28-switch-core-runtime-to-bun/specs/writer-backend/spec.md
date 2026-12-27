# Spec Delta

## MODIFIED Requirements

### Requirement: Server initialization

The writer backend SHALL be a Bun application using the Hono framework with TypeScript ESM modules. Route handlers SHALL live in separate module files under `writer/routes/`, middleware in `writer/lib/middleware.ts`, configuration in `writer/lib/config.ts`, and error responses SHALL be built with the shared `problemJson()` helper from `writer/lib/errors.ts`. 


#### Scenario: Server starts and serves static frontend
- **WHEN** the server process is started via `bun run start`
- **THEN** the server SHALL listen on plain HTTP and serve files from the `reader/` directory at the root path `/`

#### Scenario: API routes are mounted
- **WHEN** the server starts
- **THEN** all `/api/` routes SHALL be available as Hono route handlers, each imported from its respective route module, including the lore CRUD routes

#### Scenario: Modular route structure
- **WHEN** a developer inspects the `writer/routes/` directory
- **THEN** each file contains handlers for a single API domain (auth, stories, chapters, chat, plugins, prompt, lore)

#### Scenario: TypeScript type checking passes
- **WHEN** a developer runs `bun run typecheck`
- **THEN** all TypeScript files under `writer/` SHALL pass type checking without errors

#### Scenario: No TLS code paths remain

- **WHEN** a developer greps the `writer/` source tree for `cert`, `key`, `tls`, `https`, `HTTP_ONLY`, `CERT_FILE`, or `KEY_FILE`
- **THEN** there SHALL be no occurrences other than (a) comments or documentation strings, (b) the `Cache-Control: no-store` header, (c) unrelated identifiers like `apiKey`, `tlsCertKey`-style ConfigMap keys, or (d) the `LLM_*` configuration knobs — i.e. the server SHALL contain no code path that enables TLS on the server, reads cert/key files, generates self-signed certificates, or branches on `HTTP_ONLY`
