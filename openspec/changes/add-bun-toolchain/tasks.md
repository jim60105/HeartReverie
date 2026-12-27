# Tasks

Follow `design.md`. Run commands from the core repository root with Bun 1.4.4 and Deno 2.9 installed.

## 1. Manifest and type checking

- [ ] 1.1 Add `package.json`, `.npmrc`, `bunfig.toml` and `bun.lock`. Verify with `rm -rf node_modules && bun install --frozen-lockfile && bun run test:frontend`; all frontend tests pass.
- [ ] 1.2 Add `tsconfig.json` and fix the reported errors. Verify with `bun run typecheck`, exit code 0, and that `git diff` adds no `any`, `@ts-ignore` or `@ts-expect-error`.

## 2. Runtime modules

- [ ] 2.1 Add `http-bun.ts` and the selection in `http.ts`. Extend `tests/writer/runtime/http_test.ts` with a handler that waits 11 seconds before its first byte and is still answered with 200. Verify with `bun test --no-env-file --isolate ./tests/writer/runtime ./tests/writer/routes` and `deno test -A tests/writer/runtime/`.
- [ ] 2.2 Add `legacy-specifiers.ts` and its two call sites, with `tests/writer/runtime/legacy_specifiers_test.ts`. Using plugin files in a temporary directory, cover `jsr:@std/yaml@^1`, `npm:ventojs`, a package that exists only in the plugin's own `node_modules`, and an unresolvable package whose error names the specifier. On Deno the test checks only that the call is a no-op. Verify with `bun test --no-env-file --isolate ./tests/writer/runtime`.

## 3. Integration

- [ ] 3.1 Add the CI job. Verify by running its four `bun` commands locally in order.
- [ ] 3.2 Start the server on Bun against the sibling plugins, with a temporary playground: `PLAYGROUND_DIR="$(mktemp -d)" PASSPHRASE=test PORT=18080 PLUGIN_DIR=../HeartReverie_Plugins bun run start`. The log lists the same plugin count as the Deno server with the same variables, and no error. In a checkout where the plugin repository has no `node_modules`, `sd-webui-image-gen` and `cost-tracker` may report a missing package; record it, since `add-bun-toolchain-to-plugins` installs them.
- [ ] 3.3 Run `rm -rf node_modules && deno install`, commit the updated `deno.lock`, then run `deno task fmt:check && deno task lint && deno task test:coverage`. All pass.
- [ ] 3.4 Run the workspace's mandatory container check: `scripts/podman-build-run.sh`, then `podman logs heartreverie 2>&1 | grep -iE "error|warn"` prints nothing new compared with the same command on the base commit. The registries used by the Containerfile must be reachable and trusted from the host; if a pull fails on TLS trust, stop and report it, do not disable verification. The image still runs Deno and must build from the refreshed `deno.lock`.
