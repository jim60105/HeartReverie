# Tasks

Use the mapping table and file list in `design.md`. Run commands from the core repository root.

## 1. Routes

- [x] 1.1 Convert `chapters.ts`, `branch.ts`, `stories.ts`, `story-config.ts`, `export.ts` and `images.ts`, with the `stories_test.ts` and `story-config_test.ts` stubs, and test the file mode of story init and branched lore under umask `0022`. Verify with `deno test -A tests/writer/routes/`.
- [x] 1.2 Convert `lore.ts`, `prompt.ts`, the `templates-*.ts` files, the `plugin*.ts` files, `ws-auth.ts`, `ws-chat.ts` and `ws-subscribe.ts`, with the `prompt_test.ts` stub. Test the file mode of lore and template writes under umask `0022`, and symlink escapes on the plugin asset routes. Verify with `deno test -A tests/writer/routes/`.

## 2. Plugins and scripts

- [x] 2.1 Convert the four files under `plugins/`. Verify with `deno test -A tests/plugins/`.
- [x] 2.2 Convert the three files under `scripts/`, and test the three commands of `coverage.ts`. Verify with `deno test -A scripts/__tests__/`, `deno task check:vento-helpers`, and `deno task test:coverage`, which exercises merge, summary and gate.

## 3. Integration

- [x] 3.1 Both commands print nothing:

  ```sh
  git grep -nE '\bDeno\.|@std/path|@std/crypto' -- writer/routes plugins 'scripts/*.ts' ':!scripts/__tests__'
  git grep -nE '\.(isFile|isDirectory|isSymbolicLink)\b([^(]|$)|\.isSymlink' -- writer/routes plugins
  ```

- [x] 3.2 Run `deno task fmt:check && deno task lint && deno task test:backend`. All pass, with no test removed or ignored. `deno check writer/server.ts plugins/*/*.ts scripts/*.ts` passes, because no test imports the scripts. The new route tests also pass on the base commit. In a copy that has `HeartReverie_Plugins` next to it, `tests/writer/lib/plugin-manager-schema-load.test.ts` passes.
- [x] 3.3 Run the workspace's mandatory container check with the steps of `scripts/podman-build-run.sh`: build the core image and the plugins image on top of it, then run the result. Use separate image tags, container name and port, and an empty directory as playground, because the script removes a running `heartreverie` container and mounts the user's stories. `podman logs <name> 2>&1 | grep -iE "error|warn"` prints nothing new compared with the base commit. The registries must be reachable and trusted; retry a pull that fails on TLS trust, and never disable verification. Then branch a story, rewind a chapter, load a story image, save a lore passage and the template, store reading progress, and authenticate and resend over WebSocket through the running container; each returns the same status as the base commit.
