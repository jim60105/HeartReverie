# Spec Delta

## MODIFIED Requirements

### Requirement: Root Containerfile — Deno-Only Multi-Stage Build

The root `Containerfile` MUST use a multi-stage build with exactly four stages: `download` (Debian slim, installs `curl` and `ca-certificates`, obtains `dumb-init`), `deno-cache` (`docker.io/denoland/deno:debian`, caches npm then backend JSR dependencies), `frontend-build` (type-checks and builds `reader-src/` into `reader-dist` using only `deno run -A npm:` specifiers), and `final`, which MUST be the last stage. No stage SHALL use a `node:` base image or Node.js/npm tooling.


#### Scenario: No Node.js image used in any stage
- **WHEN** the root `Containerfile` is examined
- **THEN** no stage SHALL use a `node:` base image — all stages SHALL use `debian:bookworm-slim` or `docker.io/denoland/deno:debian`

#### Scenario: Frontend build uses Deno
- **WHEN** the `frontend-build` stage executes
- **THEN** it SHALL run `deno run -A npm:vue-tsc --noEmit` and `deno run -A npm:vite build` (NOT `npx vue-tsc` or `npx vite build`)

#### Scenario: Four stages present
- **WHEN** the root `Containerfile` stages are listed
- **THEN** there SHALL be exactly four named stages: `download`, `deno-cache`, `frontend-build`, and `final`

#### Scenario: openssl is not installed in the final stage

- **WHEN** the root `Containerfile` final-stage `RUN` instructions are examined
- **THEN** there SHALL be no `apt-get install` line that installs `openssl` and no `/certs` directory creation

#### Scenario: download stage provisions dumb-init

- **WHEN** the `download` stage is examined
- **THEN** it SHALL use `docker.io/library/debian:bookworm-slim`, install `curl` and `ca-certificates` via BuildKit apt cache mounts, and download the `dumb-init` static binary with SHA256 checksum verification, because the `deno:debian` base image does not include `curl`

#### Scenario: deno-cache stage caches dependencies

- **WHEN** the `deno-cache` stage is examined
- **THEN** it SHALL use `docker.io/denoland/deno:debian`, copy `deno.json`, `deno.lock`, `package.json` and `.npmrc`, run `deno install --lock=deno.lock`, then copy `writer/` and run `deno cache --lock=deno.lock writer/server.ts`

#### Scenario: frontend-build stage builds reader-dist

- **WHEN** the `frontend-build` stage is examined
- **THEN** it SHALL use `docker.io/denoland/deno:debian`, copy cached dependencies from `deno-cache` at `/deno-dir/`, copy `deno.json`, `deno.lock`, `package.json`, `.npmrc`, and `reader-src/`, set `WORKDIR` to `reader-src/`, and run `deno run -A npm:vue-tsc@^2.2.8 --noEmit` then `deno run -A npm:vite@^6.3.2 build --outDir ../reader-dist`

#### Scenario: final stage assembles the runtime image without TLS artifacts

- **WHEN** the `final` stage is examined
- **THEN** it SHALL use `docker.io/denoland/deno:debian`, copy the built frontend from `frontend-build`, install no `openssl`, create no `/certs` directory, and copy no `entrypoint.sh`

### Requirement: Deno Dependency Caching

The `deno-cache` stage MUST use `docker.io/denoland/deno:debian`, copy `deno.json`, `deno.lock`, `package.json` and `.npmrc`, and run `deno install --lock=deno.lock` to cache every declared package before any source is copied. It MUST then copy `writer/` and run `deno cache --lock=deno.lock writer/server.ts` for backend JSR packages, and subsequent stages SHALL consume the cache at `/deno-dir/`.


#### Scenario: npm dependencies cached via deno install
- **WHEN** the `deno-cache` stage `RUN` instructions are examined
- **THEN** `deno install --lock=deno.lock` SHALL be used to cache all npm packages from the import map

#### Scenario: Both backend and frontend deps cached
- **WHEN** the `deno-cache` stage completes
- **THEN** the Deno cache directory SHALL contain both backend JSR packages (e.g., `@hono/hono`) and frontend npm packages (e.g., `vue`, `vite`, `vitest`, `tailwindcss`, `ventojs`), resolved from the import map without copying individual source files

#### Scenario: Layer separation for cache efficiency
- **WHEN** the `deno-cache` stage `COPY` and `RUN` instructions are examined
- **THEN** `deno install` SHALL run before `COPY writer/` so that backend source changes do not invalidate the npm dependency cache layer

#### Scenario: Image uses the locked versions
- **WHEN** the image is built from a checkout whose `deno.lock` matches its manifests
- **THEN** the build SHALL leave `deno.lock` unchanged, and `/app/deno.lock` SHALL equal the file in the repository

### Requirement: Application Files in Root Container

The final image MUST contain every file the application needs: `writer/`, `reader-dist/`, `assets/`, `plugins/`, `system.md`, `deno.json`, `deno.lock`, `package.json`, `.npmrc`, and `LICENSE` at `/licenses/LICENSE`. All copied files MUST use `--link --chown=$UID:0 --chmod=775` for OpenShift compatibility, `plugins/state/rust/` SHALL be excluded, and `entrypoint.sh` SHALL NOT be present.


#### Scenario: Frontend output at reader-dist
- **WHEN** the final container image is inspected
- **THEN** the built frontend files SHALL be at `/app/reader-dist/` (copied from the `frontend-build` stage)

#### Scenario: No package.json in container
- **WHEN** the final container image is inspected
- **THEN** no application manifest other than the root `/app/package.json` SHALL be present, and no `node_modules` SHALL be present under `/app`

#### Scenario: Rust source excluded from image
- **WHEN** the container image is built
- **THEN** `plugins/state/rust/` SHALL NOT be present in the image, but `plugins/state/state-patches` SHALL be present

#### Scenario: No entrypoint.sh in image

- **WHEN** the final container image is inspected
- **THEN** there SHALL be no `/app/entrypoint.sh` file (the file does not exist in the source repository)

#### Scenario: application files land at their destinations

- **WHEN** the final image is inspected
- **THEN** `writer/` SHALL be at `/app/writer/`, `reader-dist/` at `/app/reader-dist/`, `assets/` at `/app/assets/`, `plugins/` at `/app/plugins/`, `system.md` at `/app/system.md`, `deno.json` at `/app/deno.json`, `deno.lock` at `/app/deno.lock`, `package.json` at `/app/package.json`, `.npmrc` at `/app/.npmrc`, and `LICENSE` at `/licenses/LICENSE`
