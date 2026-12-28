# Spec Delta

## ADDED Requirements

### Requirement: Content of the final image

The final image MUST contain every file the application needs: `writer/`, `reader-dist/`, `assets/`, `plugins/`, `themes/`, `scripts/`, `system.md`, `package.json`, `bun.lock`, runtime `node_modules/`, and `LICENSE` at `/licenses/LICENSE`. All copied files MUST use `--link --chown=$UID:0 --chmod=775` for OpenShift compatibility. `entrypoint.sh` SHALL NOT be present.

#### Scenario: Frontend output at reader-dist
- **WHEN** the final container image is inspected
- **THEN** the built frontend files SHALL be at `/app/reader-dist/` (copied from the `frontend-build` stage)

#### Scenario: Only one manifest in container
- **WHEN** the final container image is inspected
- **THEN** `/app/package.json` SHALL be the only application manifest, and `reader-src/` SHALL NOT be present

#### Scenario: No entrypoint.sh in image

- **WHEN** the final container image is inspected
- **THEN** there SHALL be no `/app/entrypoint.sh` file (the file does not exist in the source repository)

#### Scenario: application files land at their destinations

- **WHEN** the final image is inspected
- **THEN** `writer/` SHALL be at `/app/writer/`, `reader-dist/` at `/app/reader-dist/`, `assets/` at `/app/assets/`, `plugins/` at `/app/plugins/`, `themes/` at `/app/themes/`, `scripts/` at `/app/scripts/`, `system.md` at `/app/system.md`, `package.json` at `/app/package.json`, `bun.lock` at `/app/bun.lock`, and `LICENSE` at `/licenses/LICENSE`

## MODIFIED Requirements

### Requirement: .containerignore

A `.containerignore` file MUST exclude at minimum:
- `.git/`, `.gitignore`
- `.certs/`, `.env`
- `playground/`
- `tmp/`
- `openspec/`, `docs/`, `tests/`, `.agents/`
- OS/editor artifacts (`.DS_Store`, `*.swp`, `Thumbs.db`)
- `node_modules/`

#### Scenario: .containerignore excludes development artifacts

- **WHEN** the `.containerignore` file is examined
- **THEN** it SHALL exclude at minimum `.git/`, `.gitignore`, `.certs/`, `.env`, `playground/`, `tmp/`, `openspec/`, `docs/`, `tests/`, `.agents/`, OS/editor artifacts (`.DS_Store`, `*.swp`, `Thumbs.db`), and `node_modules/`

### Requirement: BuildKit Cache Mounts

All dependency installation steps (`apt-get`, `bun install`) SHOULD use BuildKit `--mount=type=cache` to speed up rebuilds. Cache mount IDs MUST include `$TARGETARCH$TARGETVARIANT` to support multi-architecture builds.

#### Scenario: dependency installs use architecture-keyed cache mounts

- **WHEN** dependency installation steps in the root `Containerfile` are examined
- **THEN** they SHOULD use BuildKit `--mount=type=cache`, and cache mount IDs MUST include `$TARGETARCH$TARGETVARIANT` to support multi-architecture builds

### Requirement: AGENTS.md Update

The project's `AGENTS.md` MUST document the container build command, the container run command with required environment variables (no `HTTP_ONLY`, `CERT_FILE`, or `KEY_FILE`), volume mounts for `playground/` only (no TLS cert mount), the published port `8080` (not `8443`), and the local default URL `http://localhost:8080` (not `https://localhost:8443`).

#### Scenario: AGENTS.md no longer documents TLS cert mount

- **WHEN** `AGENTS.md` is searched for `HTTP_ONLY`, `CERT_FILE`, `KEY_FILE`, `/certs`, `https://localhost:8443`, or `8443`
- **THEN** none of those strings SHALL appear (except where part of an unrelated outbound URL like `https://openrouter.ai`)

#### Scenario: AGENTS.md documents plain-HTTP defaults

- **WHEN** `AGENTS.md`'s container-run example is examined
- **THEN** it SHALL reference port `8080` and `http://localhost:8080`, AND its volume-mount section SHALL only list `playground/` (no optional `/certs` mount)

### Requirement: Containerization acceptance criteria

The containerization capability's acceptance criteria SHALL reflect a plain-HTTP-only contract while retaining all existing criteria: no criterion SHALL require HTTPS, self-signed TLS certificates, or a `/certs` directory, and the built image SHALL listen on port `8080` (not `8443`).

#### Scenario: Built image listens on 8080

- **WHEN** the built image is started without env overrides for `PORT`
- **THEN** the running container SHALL listen on TCP port `8080` and SHALL respond to plain-HTTP requests

#### Scenario: No HTTPS acceptance criterion remains

- **WHEN** the containerization spec's acceptance-criteria section is examined
- **THEN** there SHALL be no acceptance criterion that requires HTTPS connections, self-signed cert generation, or `/certs` directory existence

#### Scenario: remaining acceptance criteria stay in force

- **WHEN** the acceptance criteria are reviewed
- **THEN** `dumb-init` as PID 1, non-root UID 1000 with GID 0, `LABEL` last, exclusion of playground data, `.env`, `.certs/`, and development-only files from the image SHALL all remain required

## REMOVED Requirements

### Requirement: Two-Containerfile Architecture
**Reason**: The `state` plugin left this repository in April 2026. Its successor is a TypeScript plugin in the plugin repository and has no binary.
**Migration**: None. "Root Containerfile — Bun multi-stage build" describes the only Containerfile.

### Requirement: Rust Containerfile — cargo-chef Pattern
**Reason**: The `state` plugin left this repository in April 2026. Its successor is a TypeScript plugin in the plugin repository and has no binary.
**Migration**: None.

### Requirement: Rust Binary Extraction Workflow
**Reason**: The `state` plugin left this repository in April 2026. Its successor is a TypeScript plugin in the plugin repository and has no binary.
**Migration**: None.

### Requirement: Rust Binary Placement in Container
**Reason**: The `state` plugin left this repository in April 2026. Its successor is a TypeScript plugin in the plugin repository and has no binary.
**Migration**: None.

### Requirement: Handler.js Binary Path Change
**Reason**: The `state` plugin left this repository in April 2026. Its successor is a TypeScript plugin in the plugin repository and has no binary.
**Migration**: None.

### Requirement: README.md Updates — Plugin
**Reason**: The `state` plugin left this repository in April 2026. Its successor is a TypeScript plugin in the plugin repository and has no binary.
**Migration**: None. The plugin repository documents its plugins.

### Requirement: .gitignore Update
**Reason**: The `state` plugin left this repository in April 2026. Its successor is a TypeScript plugin in the plugin repository and has no binary.
**Migration**: None.

### Requirement: Root README quick start
**Reason**: It asks for a mention of the removed binary and a Bun installation in a README that is a container-only quick start. The wording of a README is reviewed by people, not by a test.
**Migration**: None. `docs-site` keeps the requirement that the README is a concise landing page.

### Requirement: Application files in the final image
**Reason**: It excludes the Rust source and demands the binary of the removed `state` plugin, and it omits `themes/` and `scripts/`.
**Migration**: "Content of the final image" keeps the rest.
