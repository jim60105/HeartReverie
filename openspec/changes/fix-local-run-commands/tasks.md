# Tasks

Follow the texts in `design.md`. Run commands from the repository root after `bun install --frozen-lockfile`. `$T` is a new, empty directory outside the repository; set it in every shell. Commit each group with a Conventional Commit message (`git commit -s`), including its ticked boxes.

Never read or write `playground/` or `.env` of the original checkout. Never run `scripts/podman-build-run.sh` with the real `podman`: it removes the container `heartreverie`.

## 1. Scripts

- [x] 1.1 Add `scripts/__tests__/shell-scripts_test.ts` from `design.md`. Verify that `bun test --no-env-file --isolate ./scripts/__tests__/shell-scripts_test.ts` fails in every step, among them "defaults follow the location of the script" and "values of the caller win".
- [x] 1.2 Change `scripts/serve.sh`. Verify that the test from 1.1 passes, that `shellcheck scripts/serve.sh` prints nothing (skip it if `shellcheck` is not installed), and that `grep -n 'HOME' scripts/serve.sh` prints nothing.
- [x] 1.3 Change the filter in `scripts/podman-build-run.sh` and the two file modes, and update `AGENTS.md` and `docs/contributing/cli-scripts.md`. Verify the modes with `git ls-files -s scripts/*.sh`: all four are `100755`. Verify the filter with stubs:
  1. `mkdir -p "$T/core" "$T/pg" "$T/bin" "$T/HeartReverie_Plugins"`, then copy the tracked files with `git ls-files -z | xargs -0 cp --parents -t "$T/core"`. Run `bun install --frozen-lockfile` and `bun run build:reader` in `$T/core`.
  2. `PASSPHRASE=p PLAYGROUND_DIR="$T/pg" timeout 5 "$T/core/scripts/serve.sh" 18941 > "$T/server.log" 2>&1` writes a real startup log. It names `$T/core` as the project.
  3. Create `$T/bin/podman`, a script that runs `cat "$T/server.log"` if its first argument is `logs` and does nothing otherwise, and `$T/bin/bun`, a script that does nothing. Make both executable.
  4. `test "$(PATH="$T/bin:$PATH" command -v podman)" = "$T/bin/podman" && PATH="$T/bin:$PATH" "$T/core/scripts/podman-build-run.sh"` uses only the stubs, prints one line with `Plugins loaded` and one with `listening` under "Waiting for server startup" and exits 0.

## 2. Quick start

- [ ] 2.1 Change the quick start in `README.md`. Verify it with an image of your own: `podman build -t f1-run:latest .`, then run the block in a new directory under `$T` as a non-root user. Replace only the image with `f1-run:latest`, the name with `f1-run` and the port with `127.0.0.1:18942:8080`. `curl -s -o /dev/null -w '%{http_code}' -X POST -H 'X-Passphrase: your-passphrase-here' http://127.0.0.1:18942/api/stories/s/n/init` prints `201`, and `playground/s/n/001.md` exists in that directory. Then run `podman rm -f f1-run`, and run the block without the `--userns` line in a second new directory under `$T`; `podman logs f1-run` shows `EACCES`. Remove the container and the image afterwards.

## 3. Acceptance

- [ ] 3.1 `bun run typecheck && bun run test:backend && bun run fmt:check && bun run lint` passes. `git diff --name-only` against the base commit lists only `README.md`, `AGENTS.md`, `docs/contributing/cli-scripts.md`, the four shell scripts, the new test and this change's directory.

## Workflow follow-up

- Before the push, the maintainer reads the Chinese wording named under "Review" in `design.md`.
