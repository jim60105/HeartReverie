# Spec: containerization

> Defines requirements for containerizing the application with one multi-stage `Containerfile` that runs on Bun.

## Purpose

This specification covers the container image of HeartReverie. One root `Containerfile` installs the packages, builds the frontend and assembles a runtime image without development packages. The design follows OCI best practices including non-root execution, proper signal handling, BuildKit cache optimization, and OpenShift compatibility.

## Requirements

### Requirement: Containerfile Syntax and Structure

The root Containerfile MUST follow these conventions:
- Begin with `# syntax=docker/dockerfile:1`
- Declare `ARG UID=1000`, `ARG VERSION=EDGE`, and `ARG RELEASE=0` at the top level
- Build stages MUST be separated by a line of exactly 40 `#` characters
- Files MUST be named `Containerfile` (not `Dockerfile`)

#### Scenario: Default UID is 1000
- **WHEN** the root `Containerfile` top-level `ARG` instructions are examined
- **THEN** the UID argument SHALL be declared as `ARG UID=1000`

### Requirement: Non-Root User Execution

- The final stage MUST create a non-root user with UID from the `$UID` build arg (default 1000) and GID 0
- The `USER` instruction MUST use the format `$UID:0` for OpenShift arbitrary UID compatibility
- All application files and directories MUST be owned by `$UID:0`

#### Scenario: Container runs as non-root with default UID 1000
- **WHEN** the container starts with default build arguments
- **THEN** the process SHALL run as UID 1000, GID 0

#### Scenario: Custom UID override
- **WHEN** the image is built with `--build-arg UID=5000`
- **THEN** the container process SHALL run as UID 5000, GID 0

### Requirement: OCI Labels

- `LABEL` instructions MUST be the very last instructions in the root Containerfile
- Labels MUST reference `ARG VERSION` and `ARG RELEASE` declared immediately before
- Labels MUST include at minimum: `org.opencontainers.image.title`, `org.opencontainers.image.description`, `org.opencontainers.image.version`, `org.opencontainers.image.licenses`

#### Scenario: OCI labels are last and reference the version args

- **WHEN** the root Containerfile's tail is examined
- **THEN** `LABEL` instructions SHALL be the very last instructions, referencing `ARG VERSION` and `ARG RELEASE` declared immediately before, and SHALL include at minimum `org.opencontainers.image.title`, `org.opencontainers.image.description`, `org.opencontainers.image.version`, and `org.opencontainers.image.licenses`

### Requirement: Instruction Ordering in Final Stage

The root Containerfile's `final` stage MUST follow this instruction order: user creation, directory creation, `COPY` instructions (dumb-init, license, runtime packages, app files — never `entrypoint.sh`), `WORKDIR`, `VOLUME`, `EXPOSE`, `USER`, `STOPSIGNAL`, `ENTRYPOINT` / `CMD`, `ARG VERSION` + `ARG RELEASE`, and `LABEL` very last.

#### Scenario: COPY list does not include entrypoint

- **WHEN** the root `Containerfile` final-stage `COPY` instructions are examined
- **THEN** there SHALL be no `COPY entrypoint.sh …` instruction (the file does not exist in the repository)

#### Scenario: Instruction order is preserved

- **WHEN** the root `Containerfile` final-stage instructions are read top-to-bottom
- **THEN** they SHALL appear in the order listed above, with `LABEL` last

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

### Requirement: Exposed Port and Signal

The root Containerfile MUST declare `EXPOSE 8080` and `STOPSIGNAL SIGTERM`.

#### Scenario: Containerfile EXPOSEs 8080

- **WHEN** the root `Containerfile`'s `EXPOSE` directive is examined
- **THEN** the value SHALL be `8080`

#### Scenario: Containerfile sets STOPSIGNAL SIGTERM

- **WHEN** the root `Containerfile`'s `STOPSIGNAL` directive is examined
- **THEN** the value SHALL be `SIGTERM`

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

- **WHEN** `AGENTS.md` is examined
- **THEN** its container-run example SHALL publish port `8080` and SHALL only mount `playground/` (no optional `/certs` mount), AND the file SHALL give `http://localhost:8080` as the local URL

### Requirement: Containerization acceptance criteria

The containerization capability's acceptance criteria SHALL reflect a plain-HTTP-only contract: no criterion SHALL require HTTPS, self-signed TLS certificates, or a `/certs` directory, and the built image SHALL listen on port `8080` (not `8443`).

#### Scenario: Built image listens on 8080

- **WHEN** the built image is started without env overrides for `PORT`
- **THEN** the running container SHALL listen on TCP port `8080` and SHALL respond to plain-HTTP requests

#### Scenario: No HTTPS acceptance criterion remains

- **WHEN** the containerization spec's acceptance-criteria section is examined
- **THEN** there SHALL be no acceptance criterion that requires HTTPS connections, self-signed cert generation, or `/certs` directory existence

#### Scenario: remaining acceptance criteria stay in force

- **WHEN** the acceptance criteria are reviewed
- **THEN** `dumb-init` as PID 1, non-root UID 1000 with GID 0, `LABEL` last, exclusion of playground data, `.env`, `.certs/`, and development-only files from the image SHALL all remain required

### Requirement: Root Containerfile — Bun multi-stage build

The root `Containerfile` MUST use a multi-stage build with exactly five stages: `download` (Debian slim, obtains `dumb-init`), `deps` (all packages), `prod-deps` (runtime packages), `frontend-build` (type-checks and builds `reader-src/` into `reader-dist/`), and `final`, which MUST be the last stage. Every stage except `download` SHALL use the same pinned `docker.io/oven/bun` tag. No stage SHALL use a `node:` or Deno base image.

#### Scenario: No Node.js image used in any stage
- **WHEN** the root `Containerfile` is examined
- **THEN** no stage SHALL use a `node:` or `denoland/deno` base image

#### Scenario: Frontend build uses Bun
- **WHEN** the `frontend-build` stage executes
- **THEN** it SHALL run `bun run build:reader`

#### Scenario: Five stages present
- **WHEN** the root `Containerfile` stages are listed
- **THEN** there SHALL be exactly five named stages: `download`, `deps`, `prod-deps`, `frontend-build`, and `final`

#### Scenario: openssl is not installed in the final stage
- **WHEN** the root `Containerfile` final-stage `RUN` instructions are examined
- **THEN** there SHALL be no `apt-get install` line that installs `openssl` and no `/certs` directory creation

#### Scenario: download stage provisions dumb-init
- **WHEN** the `download` stage is examined
- **THEN** it SHALL use `docker.io/library/debian:bookworm-slim`, install `curl` and `ca-certificates` via BuildKit apt cache mounts, and download the `dumb-init` static binary with SHA256 checksum verification

#### Scenario: frontend-build stage builds reader-dist
- **WHEN** the `frontend-build` stage is examined
- **THEN** it SHALL copy `node_modules` from `deps`, and `package.json`, `scripts/vue-tsc.ts` and `reader-src/` from the build context, before running the build

#### Scenario: A type error stops the image build
- **WHEN** a `.vue` file under `reader-src/src/` contains a type error and the image is built
- **THEN** the build SHALL fail in the `frontend-build` stage, although the base image contains no Node.js

#### Scenario: final stage assembles the runtime image without TLS artifacts
- **WHEN** the `final` stage is examined
- **THEN** it SHALL copy the built frontend from `frontend-build`, install no `openssl`, create no `/certs` directory, and copy no `entrypoint.sh`

### Requirement: Dependency layer caching

The `deps` and `prod-deps` stages MUST copy only `package.json`, `bun.lock` and `.npmrc` before running `bun install --frozen-lockfile`, so that source changes do not invalidate the dependency layers. `prod-deps` MUST add `--production`, and the final image MUST take `node_modules` from `prod-deps` only.

#### Scenario: Locked install
- **WHEN** the dependency stages are examined
- **THEN** each SHALL run `bun install --frozen-lockfile`

#### Scenario: Development packages stay out of the image
- **WHEN** the final image is inspected
- **THEN** `/app/node_modules/ventojs` SHALL exist and `/app/node_modules/vitest` SHALL NOT exist

#### Scenario: Layer separation for cache efficiency
- **WHEN** the `COPY` and `RUN` instructions of the dependency stages are examined
- **THEN** no application source SHALL be copied before `bun install`

### Requirement: Container entrypoint and start command

The `download` stage MUST fetch the `dumb-init` static binary for the target architecture (mapping at least `amd64` → `x86_64` and `arm64` → `aarch64`) with SHA256 checksum verification, and the `final` stage MUST COPY it in because the Bun base image is not required to provide `curl`. The container `ENTRYPOINT` MUST be `["dumb-init", "--"]` and the `CMD` MUST be the `sh -c` shim `["sh", "-c", "umask 0002 && exec bun --no-install --no-env-file writer/server.ts"]`.

#### Scenario: dumb-init is the container ENTRYPOINT

- **WHEN** the final-stage `ENTRYPOINT` instruction is examined
- **THEN** it SHALL be exactly `["dumb-init", "--"]`

#### Scenario: CMD is the umask + bun shell shim

- **WHEN** the final-stage `CMD` instruction is examined
- **THEN** it SHALL be a JSON-array of exactly three elements: `"sh"`, `"-c"`, and a single shell command string that contains `umask 0002`, the `exec` builtin, `bun --no-install --no-env-file`, and the `writer/server.ts` entry path

#### Scenario: Container runs dumb-init as PID 1

- **WHEN** the container starts
- **THEN** PID 1 inside the container SHALL be `dumb-init` and the Bun process SHALL be a (grand)child of PID 1, with the intervening `sh` having `exec`d into `bun`

#### Scenario: Runtime-created directories are group-writable

- **WHEN** the running container creates a new directory at runtime via `mkdir(path, { recursive: true, mode: 0o775 })`
- **THEN** the resulting directory mode SHALL be `0o775` (NOT `0o755`), because the `umask 0002` shim preserves the group-write bit

### Requirement: Content of the final image

The final image MUST contain every file the application needs: `writer/`, `reader-dist/`, `assets/`, `plugins/`, `themes/`, `scripts/introspect-hooks.ts`, `system.md`, `package.json`, `bun.lock`, runtime `node_modules/`, and `LICENSE` at `/licenses/LICENSE`. All copied files MUST use `--link --chown=$UID:0 --chmod=775` for OpenShift compatibility. `entrypoint.sh` SHALL NOT be present.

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
- **THEN** `writer/` SHALL be at `/app/writer/`, `reader-dist/` at `/app/reader-dist/`, `assets/` at `/app/assets/`, `plugins/` at `/app/plugins/`, `themes/` at `/app/themes/`, `introspect-hooks.ts` at `/app/scripts/introspect-hooks.ts`, `system.md` at `/app/system.md`, `package.json` at `/app/package.json`, `bun.lock` at `/app/bun.lock`, and `LICENSE` at `/licenses/LICENSE`

#### Scenario: Only scripts for the running container

- **WHEN** `/app/scripts/` of the final image is listed
- **THEN** it SHALL contain `introspect-hooks.ts` and no other file, because every other script builds, tests or starts a checkout
- **AND** `bun run introspect:hooks` inside the container SHALL print the hook report

### Requirement: Helper script keeps the settings of the container

`scripts/podman-build-run.sh` SHALL pass `.env` to the container and SHALL then set `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` to the port and the directories that exist inside the container; their values in `.env` SHALL NOT reach the server. It SHALL replace an absolute path of the host in `THEME_DIR`, `PROMPT_FILE`, `LOG_FILE` or `LLM_LOG_FILE` with the default path of the container and SHALL print a notice about it.

#### Scenario: Host paths in `.env`
- **WHEN** the script starts the container
- **THEN** the arguments of `podman run` SHALL set `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` after `--env-file`
- **AND** the values SHALL match the published port and the mounted directories

#### Scenario: Absolute path for a theme, prompt or log
- **WHEN** `.env` contains `THEME_DIR=/home/user/themes`
- **THEN** the arguments of `podman run` SHALL contain `THEME_DIR=/app/themes` after `--env-file`, and the output SHALL name the variable without the replaced path

#### Scenario: Paths that exist in the container
- **WHEN** `.env` contains `PROMPT_FILE=playground/_prompts/night.md` or a path below `/app/` or `/dev/`
- **THEN** the script SHALL NOT set this variable, so that the value of `.env` reaches the server

#### Scenario: Host-only prompt override
- **WHEN** the helper replaces an absolute host `PROMPT_FILE` with the container default
- **THEN** it SHALL signal the override to the server and report which setting changed without printing host paths or secrets. A preserved container or relative prompt path SHALL clear that signal

## Acceptance Criteria

1. `podman build -t heartreverie:latest .` completes successfully
2. The built image starts and the server listens on port 8080
3. The container runs as non-root (UID 1000 by default, GID 0)
4. `dumb-init` is PID 1 inside the running container
5. `LABEL` is the last instruction in the root Containerfile
6. The image does not contain playground data, `.env`, `.certs/`, or development-only files
