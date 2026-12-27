# Tasks

Follow `design.md`. Run commands from the core repository root with Bun 1.4.4. The container steps need registry access with trusted TLS; if a pull fails on certificate trust, stop and report it.

## 1. Image

- [x] 1.1 Run `podman run --rm --entrypoint id docker.io/oven/bun:1.4.4-debian bun` and record whether UID 1000 is taken (it is, by the user `bun`). Rewrite the `Containerfile` stages accordingly. Verify with `podman build -t heartreverie:latest .` and `podman run --rm --entrypoint sh heartreverie:latest -c 'id -u; id -g; ls /app'`, which prints `1000`, `0` and the application files.
- [x] 1.2 Make the type check of `.vue` files real on Bun with `scripts/vue-tsc.ts`. Verify that a type error planted in a `.vue` file stops both `bun run build:reader` and the image build.
- [x] 1.3 Update `.gitignore` and `.containerignore`. Verify that `podman run --rm --entrypoint sh heartreverie:latest -c 'ls -a /app | grep -cE "^(deno\.lock|\.env)$"'` prints `0`.

## 2. Code, scripts and workflows

- [x] 2.1 Remove the Deno adapter and the Deno branches named in design. Verify with `bun run typecheck && bun run test:backend`.
- [x] 2.2 Update `serve.sh` and `podman-build-run.sh`, reduce `deno.json`, and delete `deno.lock`. Verify with `bash -n scripts/serve.sh scripts/podman-build-run.sh`, `bun run fmt:check` and `bun run lint`.
- [x] 2.3 Update the four workflows. Verify that `git grep -nE 'deno (task|run|test|install|cache)' -- .github/workflows` lists only the two `fmt-lint` commands in `ci.yaml`, and that the YAML passes `bun run fmt:check`.
- [x] 2.4 Add the breaking changes to `CHANGELOG.md` under Unreleased, with a table that maps common `Deno.*` calls to `node:` modules for plugin authors. State that the core and plugin images must be updated together. Verify that every API in the table is one the first-party plugins used, by checking `git -C ../HeartReverie_Plugins log -p -S'Deno.' --oneline -- '*.ts'`.

## 3. Integration

- [x] 3.1 Run `bun run test:coverage`; the gate passes at 85. `git grep -nE '\bDeno\b' -- writer plugins scripts tests ':!*.md'` lists only SSTI payload strings.
- [x] 3.2 Run the plugins image with the mounts of `scripts/podman-build-run.sh`, an empty playground and a local stub upstream, then check each point against the running container and record the result:
  - The log shows no error or warning that the Deno image does not show. Result: none.
  - `cat /proc/1/comm` prints `dumb-init`. Result: yes.
  - A chat that takes longer than 10 seconds over HTTP returns 200. Result: 200 after 19.8 seconds.
  - The reader streams a chat over WebSocket. Result: the words arrive one after the other.
  - The new chapter has mode `664` and its new story directory `775`. Result: yes.
  - `sd-webui-image-gen` stores an AVIF image, and `cost-tracker` exports a parquet file. Result: both work.
  - `podman stop` ends within 5 seconds and the log contains the shutdown line. Result: 0.06 seconds, with the line.
- [x] 3.3 Run `scripts/podman-build-run.sh` itself, in a clone next to a clone of the plugin repository, and see the container start. It removes an existing container named `heartreverie`, so agree on that first. Result: exit 0, 24 plugins loaded, no warning or error in the log, and the reader answers with 200.

## Workflow follow-up

- After the push, confirm that the `latest` workflow run publishes amd64 and arm64 core images and the plugin image.
