# Tasks

Use the mapping table and file list in `design.md`. Run commands from the core repository root.

## 1. Routes

- [ ] 1.1 Convert `chapters.ts`, `branch.ts`, `stories.ts`, `story-config.ts`, `export.ts` and `images.ts`, with the `stories_test.ts` stubs. Verify with `deno test -A tests/writer/routes/`.
- [ ] 1.2 Convert `lore.ts`, `prompt.ts`, the `templates-*.ts` files, the `plugin*.ts` files, `ws-auth.ts`, `ws-chat.ts` and `ws-subscribe.ts`, with the `prompt_test.ts` stub. Verify with `deno test -A tests/writer/routes/`.

## 2. Plugins and scripts

- [ ] 2.1 Convert the four files under `plugins/`. Verify with `deno test -A tests/plugins/`.
- [ ] 2.2 Convert the three files under `scripts/`. Verify with `deno test -A scripts/__tests__/`, `deno task check:vento-helpers`, and `deno task test:coverage`, which exercises merge, summary and gate.

## 3. Integration

- [ ] 3.1 Both commands print nothing:

  ```sh
  git grep -nE '\bDeno\.|@std/path|@std/crypto' -- writer/routes plugins 'scripts/*.ts' ':!scripts/__tests__'
  git grep -nE '\.(isFile|isDirectory|isSymbolicLink)\b[^(]|\.isSymlink' -- writer/routes plugins
  ```

- [ ] 3.2 Run `deno task fmt:check && deno task lint && deno task test:backend`. All pass, with no test removed or ignored.
- [ ] 3.3 Run the workspace's mandatory container check: `scripts/podman-build-run.sh`, then `podman logs heartreverie 2>&1 | grep -iE "error|warn"` prints nothing new compared with the same command on the base commit. The registries used by the Containerfile must be reachable and trusted from the host; if a pull fails on TLS trust, stop and report it, do not disable verification. Then branch a story, rewind a chapter and load a story image through the running container; each returns the same status as before.
