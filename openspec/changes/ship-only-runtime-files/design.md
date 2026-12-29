# Design

## Context

- `Containerfile` copies `scripts/` to `/app/scripts/`. The build stage copies `scripts/vue-tsc.ts` separately, so building does not need the directory in the final image.
- `package.json` in the image contains all scripts, but only `start` (`writer/server.ts`) and `introspect:hooks` (`scripts/introspect-hooks.ts`) can work there. The documentation, the Helm chart and the workflows call nothing else inside the image. `introspect-hooks.ts` imports only from `writer/`.
- `container-file-permissions` requires `mode: 0o775` for `mkdir()` in the routes. The code does this except for `_images` in `writer/routes/branch.ts`, twice. A test can only see it without a umask.
- `podman run` lets `-e` win over `--env-file`. A trial with a scratch image confirmed it: with `PORT=9999` and host paths in the file the server stopped with `EACCES`; with the four `-e` arguments it answered on port 8080 and loaded the external plugin.
- The script mounts `playground/` and the plugin repository at fixed places in the container, and it publishes the container port 8080. The port on the host comes from `PORT` in the environment of the script, not from `.env`.

## Goals / Non-Goals

**Goals:** the image contains what it runs; the mode of new directories cannot change unnoticed.

**Non-Goals:**

- Other files of the image, `package.json` in the image, and `.containerignore`.
- Moving or renaming scripts.
- Other `mkdir()` calls: `_plugins/`, plugin settings and logs are outside the requirement about chapters, lore and prompts.
- `THEME_DIR`, `PROMPT_FILE`, `LOG_FILE` and `LLM_LOG_FILE` in `.env`. The script mounts nothing for them, and a relative path below `playground/` works in the container.
- Running the real `scripts/podman-build-run.sh`, which removes the container `heartreverie` of the user.
- A release. The entries stay in the section `[Unreleased]`.

## Decisions

**Copy the one file.** An exclusion list in `.containerignore` would also hide `scripts/vue-tsc.ts` from the build stage, and it would let every new script into the image.

**Set the values in the script instead of filtering `.env`.** The script never has to read the file, which contains secrets.

**Test the script with a stub for `podman`.** The test copies the script to an empty checkout, puts stubs for `podman`, `bun` and `sleep` first in `PATH`, and reads the arguments that the stub received. Should the stub not run, `podman build` fails on the empty checkout and `set -e` ends the script before it removes anything.

**Set the umask to 0 in the test.** The mode that arrives is then exactly the requested one. `process.umask()` applies to the whole process, and the test restores it. `bun test --isolate` runs the test files one after another.

### Patch: tests

````diff
diff --git a/scripts/__tests__/shell-scripts_test.ts b/scripts/__tests__/shell-scripts_test.ts
index 5bc3991..dca7261 100644
--- a/scripts/__tests__/shell-scripts_test.ts
+++ b/scripts/__tests__/shell-scripts_test.ts
@@ -94,3 +94,34 @@ test("serve.sh starts the checkout it belongs to", async (t) => {
     await fs.rm(root, { recursive: true });
   }
 });
+
+test("podman-build-run.sh keeps the paths and the port of the container", async () => {
+  const { root, run } = await makeCheckout("podman-build-run.sh", {
+    bun: "",
+    sleep: "",
+    podman: `case "$1" in
+  run) printf '%s\\n' "$@" >"\${0%/*}/run-args" ;;
+  logs) echo "Plugins loaded" ;;
+esac`,
+  });
+  try {
+    await fs.mkdir(join(root, "HeartReverie_Plugins"));
+    assertEquals(run({ PORT: "9001" }).status, 0);
+    const args = (await fs.readFile(join(root, "bin", "run-args"), "utf8")).split("\n");
+    const env = args.filter((_, i) => args[i - 1] === "-e");
+    assertEquals(env.map((entry) => entry.split("=")[0]).sort(), [...PATHS].sort());
+    assertEquals(args.indexOf("--env-file") < args.indexOf("-e"), true);
+
+    // The values must match the port and the directories that the script maps.
+    const mapped = args.filter((_, i) => ["-p", "-v"].includes(args[i - 1] ?? ""));
+    const targets = mapped.map((entry) => entry.split(":")[1]);
+    for (const name of ["PORT", "PLAYGROUND_DIR", "PLUGIN_DIR"]) {
+      const value = env.find((entry) => entry.startsWith(`${name}=`))?.split("=")[1];
+      assertEquals(targets.includes(value), true, `${name}=${value}`);
+    }
+    // The frontend is part of the image and not mounted.
+    assertEquals(env.includes("READER_DIR=/app/reader-dist"), true);
+  } finally {
+    await fs.rm(root, { recursive: true });
+  }
+});
diff --git a/tests/writer/routes/directory_mode_test.ts b/tests/writer/routes/directory_mode_test.ts
new file mode 100644
index 0000000..96f0542
--- /dev/null
+++ b/tests/writer/routes/directory_mode_test.ts
@@ -0,0 +1,82 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+
+import fs from "node:fs/promises";
+import { join } from "node:path";
+import process from "node:process";
+import { assertEquals } from "@std/assert";
+import { makeTempDir, test } from "../../_support/harness.ts";
+import { createApp } from "../../../writer/app.ts";
+import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
+import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
+import type { AppConfig, AppDeps } from "../../../writer/types.ts";
+
+test("routes create directories with mode 0o775", async () => {
+  process.env.PASSPHRASE = "test-pass";
+  const root = await makeTempDir({ prefix: "dir-mode-" });
+  const app = createApp({
+    config: {
+      READER_DIR: "/nonexistent-reader",
+      PLAYGROUND_DIR: root,
+      ROOT_DIR: "/nonexistent-root",
+      PROMPT_FILE: join(root, "_prompts", "system.md"),
+    } as AppConfig,
+    safePath: createSafePath(root),
+    pluginManager: {
+      getPlugins: () => [],
+      getParameters: () => [],
+      getPluginDir: () => null,
+      getBuiltinDir: () => "/nonexistent-plugins",
+      getStripTagPatterns: () => null,
+    } as unknown as PluginManager,
+    hookDispatcher: new HookDispatcher(),
+    templateEngine: null,
+    verifyPassphrase,
+  } as unknown as AppDeps);
+  const send = async (method: string, path: string, body?: unknown) => {
+    const response = await app.fetch(
+      new Request(`http://localhost${path}`, {
+        method,
+        headers: { "x-passphrase": "test-pass", "content-type": "application/json" },
+        body: JSON.stringify(body),
+      }),
+    );
+    assertEquals(response.ok, true, `${method} ${path}: ${response.status}`);
+  };
+
+  // Without a umask, the mode of a directory is exactly the one that was requested.
+  const previous = process.umask(0);
+  try {
+    await send("POST", "/api/stories/s/a/init");
+    await send("PUT", "/api/lore/story/s/a/people/hero.md", { frontmatter: {}, content: "x" });
+    await fs.mkdir(join(root, "s", "a", "_images"), { mode: 0o775 });
+    await fs.writeFile(
+      join(root, "s", "a", "_images", "_metadata.json"),
+      JSON.stringify({ images: [{ chapter: 1, status: "done", filename: "a.png" }] }),
+    );
+    await send("POST", "/api/stories/s/a/branch", { fromChapter: 1, newName: "b" });
+    await send("PUT", "/api/template", { content: "text" });
+    await send("PUT", "/api/templates", { templatePath: "lore:global:places/inn.md", source: "x" });
+  } finally {
+    process.umask(previous);
+  }
+  const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
+  const modes: Record<string, string> = {};
+  for (const entry of entries.filter((entry) => entry.isDirectory())) {
+    const path = join(entry.parentPath, entry.name);
+    modes[path.slice(root.length + 1)] = ((await fs.stat(path)).mode & 0o777).toString(8);
+  }
+  await fs.rm(root, { recursive: true });
+  const expected = [
+    "s/a/_lore/people",
+    "s/b/_lore/people",
+    "s/b/_images",
+    "_prompts",
+    "_lore/places",
+  ];
+  assertEquals(
+    expected.map((path) => modes[path]),
+    expected.map(() => "775"),
+  );
+  assertEquals([...new Set(Object.values(modes))], ["775"]);
+});
````

### Patch: code

````diff
diff --git a/.gitignore b/.gitignore
index 3e219ad..82690b9 100644
--- a/.gitignore
+++ b/.gitignore
@@ -1,5 +1,6 @@
 # Project-specific
 tmp/
+.worktrees/
 .certs/
 .env
 **/current-status.yaml
diff --git a/Containerfile b/Containerfile
index 9bb7554..80bc52b 100644
--- a/Containerfile
+++ b/Containerfile
@@ -105,7 +105,7 @@ COPY --link --chown=$UID:0 --chmod=775 --from=frontend-build /app/reader-dist/ /
 COPY --link --chown=$UID:0 --chmod=775 assets/ /app/assets/
 COPY --link --chown=$UID:0 --chmod=775 plugins/ /app/plugins/
 COPY --link --chown=$UID:0 --chmod=775 themes/ /app/themes/
-COPY --link --chown=$UID:0 --chmod=775 scripts/ /app/scripts/
+COPY --link --chown=$UID:0 --chmod=775 scripts/introspect-hooks.ts /app/scripts/
 
 WORKDIR /app
 
diff --git a/docs/contributing/cli-scripts.md b/docs/contributing/cli-scripts.md
index d0019c2..ddbd402 100644
--- a/docs/contributing/cli-scripts.md
+++ b/docs/contributing/cli-scripts.md
@@ -6,7 +6,7 @@
 |------|------|------|
 | `serve.sh` | shell | 以 Bun 啟動後端服務於 `localhost:8080`，可用參數或環境變數 `PORT` 指定其他連接埠。預設載入主專案同一層的 `HeartReverie_Plugins`；要改用其他目錄時，請在執行前以絕對路徑設定環境變數 `PLUGIN_DIR`、`PLAYGROUND_DIR` 或 `READER_DIR`。這四個變數寫在 `.env` 裡不會影響此腳本 |
 | `serve-docs.sh` | shell | 以 docsify-cli 啟動文件預覽於 `localhost:3001`，自動 watch 變更 |
-| `podman-build-run.sh` | shell | 重建核心映像檔與外掛映像檔，並啟動 `heartreverie` 容器，整合測試流程依此啟動。需要 Linux 主機、Podman、Bun、主專案的 `.env`，以及放在主專案同一層的 `HeartReverie_Plugins` |
+| `podman-build-run.sh` | shell | 重建核心映像檔與外掛映像檔，並啟動 `heartreverie` 容器，整合測試流程依此啟動。需要 Linux 主機、Podman、Bun、主專案的 `.env`，以及放在主專案同一層的 `HeartReverie_Plugins`。容器不採用 `.env` 中的 `PORT`、`PLAYGROUND_DIR`、`READER_DIR` 與 `PLUGIN_DIR`；若要改變主機上的連接埠，請在執行前設定環境變數 `PORT` |
 | `sync-playground.sh` | shell | 在本機的 `playground/` 與 Kubernetes Pod 之間同步故事資料 |
 | `coverage.ts` | Bun | 合併後端與前端的 lcov 報告、輸出行覆蓋率摘要，並檢查是否高於門檻 |
 | `check-vento-helpers.ts` | Bun | 校驗 `VENTO_HELPERS` 常數與後端註冊的 filter 一致 |
diff --git a/scripts/podman-build-run.sh b/scripts/podman-build-run.sh
index 16c640a..d82b7e7 100755
--- a/scripts/podman-build-run.sh
+++ b/scripts/podman-build-run.sh
@@ -44,11 +44,17 @@ echo "=== Running container: $CONTAINER_NAME ==="
 # host UID 1000 to container UID 0, leaving appuser unable to write.
 # The :z label option lets SELinux relabel the host directories with a shared
 # container context (use :Z for a private label if no other container needs them).
+# The paths and the port in .env are meant for the host, so the values of the
+# container follow --env-file and win.
 podman run -d \
   --name "$CONTAINER_NAME" \
   -p "${PORT}:8080" \
   --userns=keep-id \
   --env-file "$PROJECT_DIR/.env" \
+  -e PORT=8080 \
+  -e PLAYGROUND_DIR=/app/playground \
+  -e READER_DIR=/app/reader-dist \
+  -e PLUGIN_DIR=/app/external-plugins \
   -v "$PROJECT_DIR/playground:/app/playground:z" \
   -v "$PROJECT_DIR/plugins:/app/plugins:z" \
   -v "$PLUGINS_DIR:/app/external-plugins:z" \
diff --git a/writer/routes/branch.ts b/writer/routes/branch.ts
index 22c514b..76786e7 100644
--- a/writer/routes/branch.ts
+++ b/writer/routes/branch.ts
@@ -233,7 +233,7 @@ export function registerBranchRoutes(app: Hono, deps: Pick<AppDeps, "safePath">)
             !entry.filename.includes(".."),
         );
         if (filteredEntries.length > 0) {
-          await fs.mkdir(join(destDir, "_images"), { recursive: true });
+          await fs.mkdir(join(destDir, "_images"), { recursive: true, mode: 0o775 });
           await fs.writeFile(
             join(destDir, "_images", "_metadata.json"),
             JSON.stringify({ images: filteredEntries }, null, 2),
@@ -247,7 +247,7 @@ export function registerBranchRoutes(app: Hono, deps: Pick<AppDeps, "safePath">)
 
       // Copy image files referenced by filtered metadata entries
       if (filteredEntries.length > 0) {
-        await fs.mkdir(join(destDir, "_images"), { recursive: true });
+        await fs.mkdir(join(destDir, "_images"), { recursive: true, mode: 0o775 });
         for (const entry of filteredEntries) {
           if (!entry.filename) continue;
           try {
````

### Patch: changelog

The entries describe the changes of the batch as they were implemented. The first version of this patch lacked three of them: the theme properties that no longer have an effect, the faulty pattern that broke the others, and the directory for characters in the documentation.

````diff
diff --git a/CHANGELOG.md b/CHANGELOG.md
index bdb2cd8..5209099 100644
--- a/CHANGELOG.md
+++ b/CHANGELOG.md
@@ -7,10 +7,14 @@ and this project adheres to [Semantic Versioning](https://semver.org/).
 
 ## [Unreleased]
 
+### Added
+
+- **The prompt preview points out misspelled variables.** A variable that does not exist renders as empty text without an error. When its name nearly matches an existing one, the preview now names both, and the server logs a warning whenever it renders the prompt. The prompt does not change and no request is blocked. A variable without a similar name causes no hint, because its plugin may just not be installed; neither does a variable that the template tests with `if`. In the response of `POST /api/stories/:series/:name/preview-prompt`, the list `misspelledVariables` replaces `errors`, which was always empty, and the placeholder `variables.scenario` is gone.
+
 ### Changed
 
 - **`.env` values are taken literally.** When the server loads `.env` from its working directory, it no longer expands `$VAR` or `${VAR}` in unquoted values, so a passphrase or key that contains `$` now works without quoting. If your file relied on expansion, write the full value. In double-quoted values `\n` is still a line break, but `\t` and `\r` are no longer converted; `\"` keeps its backslash, so use single quotes around a value that contains a double quote. A multi-line value keeps a line break next to its quotes. Backticks around a value now act as quotes. Variables passed with `--env-file`, Helm or an orchestrator are not affected.
-- **BREAKING: the engine runs on Bun instead of Deno.** The container image now contains Bun 1.4.4. Stories, prompts, settings, environment variables, the HTTP and WebSocket APIs and the plugin manifest stay the same. If you use the plugin image, update it together with the core image, because older plugins do not load on the new engine. To go back, deploy the previous tags of both images; your data needs no conversion.
+- **BREAKING: the engine runs on Bun instead of Deno.** The container image now contains Bun 1.4.4. The switch itself does not change stories, prompts, settings, environment variables, the HTTP and WebSocket APIs or the plugin manifest; other entries describe separate changes to them. If you use the plugin image, update it together with the core image, because older plugins do not load on the new engine. To go back, deploy the previous tags of both images; your data needs no conversion.
 - **BREAKING: development uses `bun install` and `bun run <script>`.** They replace `deno task <task>`, and `scripts/serve.sh` and `scripts/podman-build-run.sh` need Bun. The formatter and the linter are now Biome, which `bun install` installs, so Deno is no longer needed.
 - **BREAKING: backend plugins can no longer use the `Deno` global.** A plugin that calls it while it loads is skipped with an error in the log; the other plugins still load. A plugin that calls it only in a hook or a route loads and then fails when that code runs, so a clean start is no proof that it works. Use the `node:` modules instead:
 
@@ -34,9 +38,19 @@ and this project adheres to [Semantic Versioning](https://semver.org/).
 - **BREAKING: the engine no longer provides or downloads packages for backend plugins.** A plugin that imports packages needs its own `package.json` and has to be installed with `bun install` in its directory, or in a directory above it. `jsr:` and `npm:` specifiers still work, but only for installed packages, and the version in the specifier is ignored; if the plugin has no copy, the engine's own one is used when it has the package. Bare names such as `@std/path` or `@std/yaml` are no longer mapped by the engine and only resolve from the plugin's location. `@std/path`, `@std/crypto` and `@std/dotenv` are not part of the engine at all; `node:path` and `node:crypto` cover most uses.
 - **Plugin routes see less in `c.env`.** For the peer address it holds only `remoteAddr.hostname`; the port, the transport and `completed` are gone.
 - **Requests from backend plugins end after about six minutes without data.** Bun's `fetch` aborts a request that receives nothing for that long with a `TimeoutError`; Deno has no such limit. The engine turns the limit off for its own model requests, but not for requests that a plugin sends. If your plugin calls a slower service, such as image generation, pass `timeout: false` together with your own limit, for example `signal: AbortSignal.timeout(15 * 60 * 1000)`.
+- **BREAKING: strip-tag patterns follow their own flags.** The reader, the prompt and the story export used to match every pattern in `promptStripTags` and `displayStripTags` without regard to letter case, whatever its flags said, and `m` and `s` had no effect. Now the flags `i`, `m` and `s` apply to the pattern that declares them. A pattern without `i` is therefore case-sensitive: `/<Task>.*?<\/Task>/g` in your own plugin no longer removes `<task>`, and `/<Task>.*?<\/Task>/gi` still does. A pattern with another or a repeated flag is skipped with a warning. Plain tag names still ignore case.
+- **Ten colour and font properties no longer have an effect in themes.** The plugin settings page, the template editor and the code editor used to read `bg-warning`, `border-warning`, `text-warning`, the same three names for `info` and `error`, and `font-monospace`. No built-in theme declares them, and the pages now use the fixed values that were visible before. If your own theme declares one of these names, it loses that effect.
+- **The container image contains only the script that it can run.** `bun run introspect:hooks` still works inside the container; the development scripts in `/app/scripts/` are gone. Run those from a checkout.
 
 ### Fixed
 
+- **The connection no longer breaks after one minute.** The server closed the WebSocket 60 seconds after you opened a story, and a generation that took longer than a minute could be cut off in the middle. An open story, a running generation or a running plugin action now keeps the connection. A connection without any of these is still closed after 60 seconds.
+- **Plugin settings survive a failed save.** An error used to replace the whole form, together with your edits. It now appears as a notification, also when you have already left the page, and the edits stay. Resetting the form clears its validation messages, and a late answer no longer brings back an error of the discarded edit.
+- **Actions in plugin settings load the option lists again.** With `reloadOptionsOnSuccess`, a plugin asks for the options of its fields to be fetched again after a successful action, such as a connection test. Since the redesign of the settings form this did nothing. Your edits stay.
+- **One faulty strip-tag pattern no longer breaks the others.** A pattern that refers to a named group it does not contain, such as `\k<tag>` without `(?<tag>…)`, made all patterns fail as soon as another one had a named group. It is now skipped with a warning.
+- **The template editor saves a prompt file whose name contains a backslash.** With such a `PROMPT_FILE`, saving failed with an error.
+- **The documentation names the directory from which the default prompt reads characters.** The page about the lore codex used `_lore/characters/`, but the shipped `system.md` reads `lore_character`. If you followed the page, your characters may be missing from the default prompt. Add the tag `character` to these passages, or rename the directory to `_lore/character/`. If your own template reads `lore_characters`, change that name after renaming the directory.
+- **`scripts/podman-build-run.sh` ignores the port and the main directories from `.env`.** `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` describe the host, but their values used to reach the container. The server then stopped at startup, could not be reached, or ran without the external plugins. The script now sets the values of the container.
 - **Saving works for files that another user ID owns, as long as the server may write them.** When a lore passage or the prompt template had been created under another user ID, as can happen on OpenShift, saving it failed with an error, because only the owner may change the permissions of a file. Version 0.14.0 also left the file empty. The text is now saved, and the server logs a warning if it cannot set the permissions to 664.
 - **Lore requests for a directory get a clear answer.** Reading or deleting a path that is a directory returns 404, and saving over one returns 409, instead of 500. Deleting an empty directory no longer removes it. The template editor gets the same answers when it reads or saves a template.
 - **The settings of two plugins no longer mix.** When you opened another plugin before the settings of the first had arrived, the page could show the settings of the first and save them for the second. An edit just before the switch could validate the wrong plugin or block the save button of the other one. Edits that you make while a save is running now stay marked as unsaved.
````


## Human review

A person reviews the wording of the new entries in `CHANGELOG.md` and of the changed row in `docs/contributing/cli-scripts.md` (Traditional Chinese as used in Taiwan); no test checks it.

## Risks / Trade-offs

- [Somebody uses another script inside the container] → none of them can work there without a checkout or development dependencies.
