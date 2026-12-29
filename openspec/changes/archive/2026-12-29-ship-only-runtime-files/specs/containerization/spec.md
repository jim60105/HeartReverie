## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Helper script keeps the settings of the container

`scripts/podman-build-run.sh` SHALL pass `.env` to the container and SHALL then set `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` to the port and the directories that exist inside the container. Values of these variables in `.env` describe the host and SHALL NOT reach the server in the container.

#### Scenario: Host paths in `.env`
- **WHEN** the script starts the container
- **THEN** the arguments of `podman run` SHALL set the four variables after `--env-file`
- **AND** the values SHALL match the published port and the mounted directories
