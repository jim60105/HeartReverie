# Spec: containerization

> Defines requirements for containerizing the application using a two-Containerfile architecture: a Bun-only root Containerfile and a separate Rust CLI builder.

## Purpose

This specification covers the containerization strategy for the MD Story Tools application. It defines a two-Containerfile architecture that separates the Rust binary compilation from the Bun application build, enabling developers without the Rust toolchain to build and run the main application container. The design follows OCI best practices including non-root execution, proper signal handling, BuildKit cache optimization, and OpenShift compatibility.

## Requirements

### Requirement: Two-Containerfile Architecture

The containerization MUST use two separate Containerfiles:

1. **Root `Containerfile`** — Bun-only container for the main application. MUST NOT contain any Rust build stages. The Rust binary is COPYd from the source tree as a pre-built artifact.
2. **`plugins/state/rust/Containerfile`** — Rust CLI builder that compiles the `state-patches` binary and supports `--output` extraction.

#### Scenario: Two Containerfiles with separated responsibilities

- **WHEN** the repository's Containerfiles are examined
- **THEN** the root `Containerfile` SHALL build only the Bun application, copying the pre-built Rust binary from the source tree with no Rust build stage, and `plugins/state/rust/Containerfile` SHALL be the only file that compiles `state-patches` and supports `--output` extraction

### Requirement: Rust Containerfile — cargo-chef Pattern

The Rust Containerfile at `plugins/state/rust/Containerfile` MUST use the cargo-chef pattern with stages `chef`, `planner`, `cook`, `builder`, and `binary`, where `binary` is the last stage and no `final` runtime stage exists. Every cargo invocation MUST target the host triple detected via `rustc -vV` and saved to `/tmp/rust-target`, so `RUSTFLAGS` static linking applies only to the final binary, which is copied with the glob `target/*/release/state-patches`.

#### Scenario: chef stage prepares static musl builds

- **WHEN** the `chef` stage is examined
- **THEN** it SHALL be based on `docker.io/lukemathwalker/cargo-chef:latest-rust-alpine` (musl, statically linked), declare `WORKDIR /app`, create `/licenses`, set `ENV RUSTFLAGS="-C target-feature=+crt-static"` for explicit static linking, and save the host triple detected by `rustc -vV | sed -n 's|host: ||p'` to `/tmp/rust-target`

#### Scenario: planner, cook, and builder stages produce the binary

- **WHEN** the `planner`, `cook`, and `builder` stages are examined
- **THEN** `planner` SHALL run `cargo chef prepare --recipe-path recipe.json` with bind-mounted `Cargo.toml`, `Cargo.lock`, and `src/`, `cook` SHALL install system build dependencies via BuildKit apk cache mounts keyed by `$TARGETARCH$TARGETVARIANT`, mount the recipe, and run `cargo chef cook --release --locked --target "$(cat /tmp/rust-target)"`, and `builder` SHALL run `cargo build --release --locked --target "$(cat /tmp/rust-target)"` with bind-mounted sources, producing `target/*/release/state-patches`

#### Scenario: binary stage extracts the compiled binary

- **WHEN** the Rust Containerfile's last stage is examined
- **THEN** it SHALL be `FROM scratch AS binary`, COPY the builder's `target/*/release/state-patches` via that glob for `--output` extraction, and the file SHALL contain no `final` stage

### Requirement: Rust Binary Extraction Workflow

The Rust Containerfile MUST support the `--output` flag for binary extraction:

```bash
cd plugins/state
podman build --output=. --target=binary -f rust/Containerfile rust/
```

This command MUST produce the binary at `plugins/state/state-patches` (at the plugin root, NOT inside `rust/target/`).

The extracted binary MUST be committed to git so that:
- The root Containerfile can COPY it without needing Rust
- Developers without the Rust toolchain can still build and run the main application

#### Scenario: --output extraction places the binary at the plugin root

- **WHEN** `cd plugins/state && podman build --output=. --target=binary -f rust/Containerfile rust/` is run
- **THEN** the binary SHALL be produced at `plugins/state/state-patches` (at the plugin root, NOT inside `rust/target/`) and SHALL be committed to git, so the root Containerfile can COPY it without Rust and developers without the Rust toolchain can still build and run the application

### Requirement: Containerfile Syntax and Structure

The root Containerfile MUST follow these conventions:
- Begin with `# syntax=docker/dockerfile:1`
- Declare `ARG UID=1000`, `ARG VERSION=EDGE`, and `ARG RELEASE=0` at the top level
- Build stages MUST be separated by a line of exactly 40 `#` characters
- Files MUST be named `Containerfile` (not `Dockerfile`)

#### Scenario: Default UID is 1000
- **WHEN** the root `Containerfile` top-level `ARG` instructions are examined
- **THEN** the UID argument SHALL be declared as `ARG UID=1000`

### Requirement: Rust Binary Placement in Container

The pre-built `state-patches` binary MUST be placed at `/app/plugins/state/state-patches` in the final image. This path corresponds to the updated `handler.js` which resolves the binary at `plugins/state/state-patches` relative to `context.rootDir`.

#### Scenario: pre-built binary lands at the expected path

- **WHEN** the final image is inspected
- **THEN** the `state-patches` binary SHALL be present at `/app/plugins/state/state-patches`, the path that `handler.js` resolves relative to `context.rootDir`

### Requirement: Handler.js Binary Path Change

The `state` plugin handler (`plugins/state/handler.js`) MUST be updated to resolve the binary path as:

```javascript
path.join(context.rootDir, 'plugins', 'state', 'state-patches')
```

Instead of the current path:

```javascript
path.join(context.rootDir, 'plugins', 'state', 'rust', 'target', 'release', 'state-patches')
```

#### Scenario: handler resolves the binary at the plugin root

- **WHEN** `plugins/state/handler.js` builds the binary path
- **THEN** it SHALL use `path.join(context.rootDir, 'plugins', 'state', 'state-patches')` instead of the previous `path.join(context.rootDir, 'plugins', 'state', 'rust', 'target', 'release', 'state-patches')`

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
- `plugins/state/rust/` — Rust source not needed (pre-built binary is at plugin root)
- `openspec/`, `docs/`, `tests/`, `.agents/`
- OS/editor artifacts (`.DS_Store`, `*.swp`, `Thumbs.db`)
- `node_modules/`

#### Scenario: .containerignore excludes development artifacts

- **WHEN** the `.containerignore` file is examined
- **THEN** it SHALL exclude at minimum `.git/`, `.gitignore`, `.certs/`, `.env`, `playground/`, `tmp/`, `plugins/state/rust/`, `openspec/`, `docs/`, `tests/`, `.agents/`, OS/editor artifacts (`.DS_Store`, `*.swp`, `Thumbs.db`), and `node_modules/`

### Requirement: Exposed Port and Signal

The root Containerfile MUST declare `EXPOSE 8080` and `STOPSIGNAL SIGTERM`.

#### Scenario: Containerfile EXPOSEs 8080

- **WHEN** the root `Containerfile`'s `EXPOSE` directive is examined
- **THEN** the value SHALL be `8080`

#### Scenario: Containerfile sets STOPSIGNAL SIGTERM

- **WHEN** the root `Containerfile`'s `STOPSIGNAL` directive is examined
- **THEN** the value SHALL be `SIGTERM`

### Requirement: BuildKit Cache Mounts

All dependency installation steps (apt-get in Rust Containerfile, `bun install`) SHOULD use BuildKit `--mount=type=cache` to speed up rebuilds. Cache mount IDs MUST include `$TARGETARCH$TARGETVARIANT` to support multi-architecture builds.

#### Scenario: dependency installs use architecture-keyed cache mounts

- **WHEN** dependency installation steps in the Rust Containerfile and the root Containerfile are examined
- **THEN** they SHOULD use BuildKit `--mount=type=cache`, and cache mount IDs MUST include `$TARGETARCH$TARGETVARIANT` to support multi-architecture builds

### Requirement: README.md Updates — Plugin

The `plugins/state/README.md` MUST be updated to:
- Document how to build the binary via the Rust Containerfile with `--output` extraction
- Include the Rust toolchain requirement (moved from root README — Rust is only needed for plugin development)
- Document the new binary output path at `plugins/state/state-patches` (not inside `rust/target/`)

#### Scenario: plugin README documents the Rust Containerfile build

- **WHEN** `plugins/state/README.md` is examined
- **THEN** it SHALL document building the binary via the Rust Containerfile with `--output` extraction, state that the Rust toolchain is required only for plugin development, and document the output path `plugins/state/state-patches` (not inside `rust/target/`)

### Requirement: AGENTS.md Update

The project's `AGENTS.md` MUST document container build commands for both Containerfiles, the container run command with required environment variables (no `HTTP_ONLY`, `CERT_FILE`, or `KEY_FILE`), volume mounts for `playground/` only (no TLS cert mount), the published port `8080` (not `8443`), and the local default URL `http://localhost:8080` (not `https://localhost:8443`).

#### Scenario: AGENTS.md no longer documents TLS cert mount

- **WHEN** `AGENTS.md` is searched for `HTTP_ONLY`, `CERT_FILE`, `KEY_FILE`, `/certs`, `https://localhost:8443`, or `8443`
- **THEN** none of those strings SHALL appear (except where part of an unrelated outbound URL like `https://openrouter.ai`)

#### Scenario: AGENTS.md documents plain-HTTP defaults

- **WHEN** `AGENTS.md`'s container-run example is examined
- **THEN** it SHALL reference port `8080` and `http://localhost:8080`, AND its volume-mount section SHALL only list `playground/` (no optional `/certs` mount)

### Requirement: .gitignore Update

The `.gitignore` MUST be updated to ensure `plugins/state/state-patches` (the pre-built binary) is NOT ignored. If there is a pattern that would match it, an explicit negation (`!plugins/state/state-patches`) MUST be added.

#### Scenario: pre-built binary is tracked by git

- **WHEN** `.gitignore` is checked against `plugins/state/state-patches`
- **THEN** no pattern SHALL ignore that path, and an explicit `!plugins/state/state-patches` negation MUST be added if any existing pattern would match it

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
- **THEN** `dumb-init` as PID 1, non-root UID 1000 with GID 0, `LABEL` last, exclusion of playground data, `.env`, `.certs/`, Rust source, and development-only files from the image, `handler.js` resolving the binary, a Bun-only quick start in the root README, and the plugin README's Containerfile workflow SHALL all remain required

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

### Requirement: Application files in the final image

The final image MUST contain every file the application needs: `writer/`, `reader-dist/`, `assets/`, `plugins/`, `system.md`, `package.json`, `bun.lock`, runtime `node_modules/`, and `LICENSE` at `/licenses/LICENSE`. All copied files MUST use `--link --chown=$UID:0 --chmod=775` for OpenShift compatibility, `plugins/state/rust/` SHALL be excluded, and `entrypoint.sh` SHALL NOT be present.

#### Scenario: Frontend output at reader-dist
- **WHEN** the final container image is inspected
- **THEN** the built frontend files SHALL be at `/app/reader-dist/` (copied from the `frontend-build` stage)

#### Scenario: Only one manifest in container
- **WHEN** the final container image is inspected
- **THEN** `/app/package.json` SHALL be the only application manifest, and `reader-src/` SHALL NOT be present

#### Scenario: Rust source excluded from image
- **WHEN** the container image is built
- **THEN** `plugins/state/rust/` SHALL NOT be present in the image, but `plugins/state/state-patches` SHALL be present

#### Scenario: No entrypoint.sh in image

- **WHEN** the final container image is inspected
- **THEN** there SHALL be no `/app/entrypoint.sh` file (the file does not exist in the source repository)

#### Scenario: application files land at their destinations

- **WHEN** the final image is inspected
- **THEN** `writer/` SHALL be at `/app/writer/`, `reader-dist/` at `/app/reader-dist/`, `assets/` at `/app/assets/`, `plugins/` at `/app/plugins/`, `system.md` at `/app/system.md`, `package.json` at `/app/package.json`, `bun.lock` at `/app/bun.lock`, and `LICENSE` at `/licenses/LICENSE`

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

### Requirement: Root README quick start

The root `README.md` MUST be updated to:
- **Remove** the Rust toolchain from the quick start prerequisites (only Bun is required for the main app)
- Remove the `cargo build --release` step from the quick start
- Reference the pre-built binary in `plugins/state/state-patches`
- Add container build and run instructions as an alternative deployment path

#### Scenario: root README documents a Bun-only quick start

- **WHEN** the root `README.md` quick start is examined
- **THEN** it SHALL list only Bun as a prerequisite, contain no `cargo build --release` step, reference the pre-built binary at `plugins/state/state-patches`, and document container build and run commands as an alternative deployment path

## Acceptance Criteria

1. `podman build --output=. --target=binary -f plugins/state/rust/Containerfile plugins/state/rust/` produces a working static binary
2. The binary at `plugins/state/state-patches` can be committed to git
3. `podman build -t heartreverie:latest .` completes successfully (Bun-only, no Rust build)
4. The built image starts and the server listens on port 8080
5. The `state-patches` binary is executable and at `/app/plugins/state/state-patches` inside the container
6. The container runs as non-root (UID 1000 by default, GID 0)
7. `dumb-init` is PID 1 inside the running container
8. `LABEL` is the last instruction in the root Containerfile
9. The image does not contain playground data, `.env`, `.certs/`, Rust source code, or development-only files
10. `handler.js` correctly resolves the binary at `plugins/state/state-patches`
11. Root `README.md` does not require Rust toolchain for quick start
12. Plugin `README.md` documents the Containerfile build workflow
