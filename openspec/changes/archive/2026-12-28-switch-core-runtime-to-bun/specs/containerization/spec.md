# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Two-Containerfile Architecture

The containerization MUST use two separate Containerfiles:

1. **Root `Containerfile`** — Bun-only container for the main application. MUST NOT contain any Rust build stages. The Rust binary is COPYd from the source tree as a pre-built artifact.
2. **`plugins/state/rust/Containerfile`** — Rust CLI builder that compiles the `state-patches` binary and supports `--output` extraction.

#### Scenario: Two Containerfiles with separated responsibilities

- **WHEN** the repository's Containerfiles are examined
- **THEN** the root `Containerfile` SHALL build only the Bun application, copying the pre-built Rust binary from the source tree with no Rust build stage, and `plugins/state/rust/Containerfile` SHALL be the only file that compiles `state-patches` and supports `--output` extraction

### Requirement: Instruction Ordering in Final Stage

The root Containerfile's `final` stage MUST follow this instruction order: user creation, directory creation, `COPY` instructions (dumb-init, license, runtime packages, app files — never `entrypoint.sh`), `WORKDIR`, `VOLUME`, `EXPOSE`, `USER`, `STOPSIGNAL`, `ENTRYPOINT` / `CMD`, `ARG VERSION` + `ARG RELEASE`, and `LABEL` very last.

#### Scenario: COPY list does not include entrypoint

- **WHEN** the root `Containerfile` final-stage `COPY` instructions are examined
- **THEN** there SHALL be no `COPY entrypoint.sh …` instruction (the file does not exist in the repository)

#### Scenario: Instruction order is preserved

- **WHEN** the root `Containerfile` final-stage instructions are read top-to-bottom
- **THEN** they SHALL appear in the order listed above, with `LABEL` last

### Requirement: BuildKit Cache Mounts

All dependency installation steps (apt-get in Rust Containerfile, `bun install`) SHOULD use BuildKit `--mount=type=cache` to speed up rebuilds. Cache mount IDs MUST include `$TARGETARCH$TARGETVARIANT` to support multi-architecture builds.

#### Scenario: dependency installs use architecture-keyed cache mounts

- **WHEN** dependency installation steps in the Rust Containerfile and the root Containerfile are examined
- **THEN** they SHOULD use BuildKit `--mount=type=cache`, and cache mount IDs MUST include `$TARGETARCH$TARGETVARIANT` to support multi-architecture builds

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

## REMOVED Requirements

### Requirement: Root Containerfile — Deno-Only Multi-Stage Build

**Reason**: Replaced by `Root Containerfile — Bun multi-stage build`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Root Containerfile — Bun multi-stage build` in this specification.

### Requirement: Deno Dependency Caching

**Reason**: Replaced by `Dependency layer caching`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Dependency layer caching` in this specification.

### Requirement: Application Files in Root Container

**Reason**: Replaced by `Application files in the final image`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Application files in the final image` in this specification.

### Requirement: dumb-init as PID 1

**Reason**: Replaced by `Container entrypoint and start command`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Container entrypoint and start command` in this specification.

### Requirement: README.md Updates — Root

**Reason**: Replaced by `Root README quick start`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Root README quick start` in this specification.
