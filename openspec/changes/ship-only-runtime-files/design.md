# Design

## Context

- `Containerfile` copies `scripts/` to `/app/scripts/`. The build stage copies `scripts/vue-tsc.ts` separately, so building does not need the directory in the final image.
- `package.json` in the image contains all scripts, but only `start` (`writer/server.ts`) and `introspect:hooks` (`scripts/introspect-hooks.ts`) can work there. The documentation, the Helm chart and the workflows call nothing else inside the image. `introspect-hooks.ts` imports only from `writer/`.
- `container-file-permissions` requires `mode: 0o775` for `mkdir()` in the routes. The code does this. A test can only see it without a umask.

## Goals / Non-Goals

**Goals:** the image contains what it runs; the mode of new directories cannot change unnoticed.

**Non-Goals:**

- Other files of the image, `package.json` in the image, and `.containerignore`.
- Moving or renaming scripts.
- Code of the routes.
- A release. The entries stay in the section `[Unreleased]`.

## Decisions

**Copy the one file.** An exclusion list in `.containerignore` would also hide `scripts/vue-tsc.ts` from the build stage, and it would let every new script into the image.

**Set the umask to 0 in the test.** The mode that arrives is then exactly the requested one. `process.umask()` applies to the whole process, and the test restores it. `bun test --isolate` runs the test files one after another.

### Patch: test

````diff
diff --git a/tests/writer/routes/directory_mode_test.ts b/tests/writer/routes/directory_mode_test.ts
new file mode 100644
index 0000000..c96bf84
--- /dev/null
+++ b/tests/writer/routes/directory_mode_test.ts
@@ -0,0 +1,70 @@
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
+  const expected = ["s", "s/a", "s/a/_lore/people", "s/b/_lore/people", "_prompts", "_lore/places"];
+  assertEquals(
+    expected.map((path) => modes[path]),
+    expected.map(() => "775"),
+  );
+  assertEquals([...new Set(Object.values(modes))], ["775"]);
+});
````

### Patch: image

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
 
````

### Patch: changelog

````diff
diff --git a/CHANGELOG.md b/CHANGELOG.md
index bdb2cd8..396fa96 100644
--- a/CHANGELOG.md
+++ b/CHANGELOG.md
@@ -7,6 +7,10 @@ and this project adheres to [Semantic Versioning](https://semver.org/).
 
 ## [Unreleased]
 
+### Added
+
+- **The prompt preview points out misspelt variables.** A variable that does not exist renders as empty text without an error. When its name nearly matches an existing one, the preview now names both, and the server logs a warning during generation. The prompt itself does not change. In the response of `POST /api/stories/:series/:name/preview-prompt`, the list `misspelledVariables` replaces `errors`, which was always empty, and the placeholder `variables.scenario` is gone.
+
 ### Changed
 
 - **`.env` values are taken literally.** When the server loads `.env` from its working directory, it no longer expands `$VAR` or `${VAR}` in unquoted values, so a passphrase or key that contains `$` now works without quoting. If your file relied on expansion, write the full value. In double-quoted values `\n` is still a line break, but `\t` and `\r` are no longer converted; `\"` keeps its backslash, so use single quotes around a value that contains a double quote. A multi-line value keeps a line break next to its quotes. Backticks around a value now act as quotes. Variables passed with `--env-file`, Helm or an orchestrator are not affected.
@@ -34,9 +38,15 @@ and this project adheres to [Semantic Versioning](https://semver.org/).
 - **BREAKING: the engine no longer provides or downloads packages for backend plugins.** A plugin that imports packages needs its own `package.json` and has to be installed with `bun install` in its directory, or in a directory above it. `jsr:` and `npm:` specifiers still work, but only for installed packages, and the version in the specifier is ignored; if the plugin has no copy, the engine's own one is used when it has the package. Bare names such as `@std/path` or `@std/yaml` are no longer mapped by the engine and only resolve from the plugin's location. `@std/path`, `@std/crypto` and `@std/dotenv` are not part of the engine at all; `node:path` and `node:crypto` cover most uses.
 - **Plugin routes see less in `c.env`.** For the peer address it holds only `remoteAddr.hostname`; the port, the transport and `completed` are gone.
 - **Requests from backend plugins end after about six minutes without data.** Bun's `fetch` aborts a request that receives nothing for that long with a `TimeoutError`; Deno has no such limit. The engine turns the limit off for its own model requests, but not for requests that a plugin sends. If your plugin calls a slower service, such as image generation, pass `timeout: false` together with your own limit, for example `signal: AbortSignal.timeout(15 * 60 * 1000)`.
+- **BREAKING: strip-tag patterns follow their own flags.** The engine used to match every pattern in `promptStripTags` and `displayStripTags` without regard to letter case, whatever its flags said. Now the flags `i`, `m` and `s` apply to the pattern that declares them, so `/<Task>.*/g` no longer removes `<task>`; write `/gi` to keep that. Patterns with another flag are skipped with a warning. Plain tag names still ignore case.
+- **The container image contains only the scripts that it can run.** `bun run introspect:hooks` still works inside the container; the development scripts in `/app/scripts/` are gone.
 
 ### Fixed
 
+- **The connection no longer breaks after one minute.** The server closed the WebSocket 60 seconds after you opened a story, and a generation that took longer than a minute could be cut off in the middle. The time limit for silent connections now pauses while a generation runs or a story is open.
+- **Plugin settings survive a failed save.** An error used to replace the whole form, together with your edits. It now appears as a notification, also when you have already left the page. Resetting the form no longer shows an error of the discarded edit.
+- **Actions in plugin settings load the option lists again.** After a successful action such as a connection test, a plugin can ask for the options of its fields to be fetched again. Since the redesign of the settings form this did nothing.
+- **The template editor saves a prompt file whose name contains a backslash.**
 - **Saving works for files that another user ID owns, as long as the server may write them.** When a lore passage or the prompt template had been created under another user ID, as can happen on OpenShift, saving it failed with an error, because only the owner may change the permissions of a file. Version 0.14.0 also left the file empty. The text is now saved, and the server logs a warning if it cannot set the permissions to 664.
 - **Lore requests for a directory get a clear answer.** Reading or deleting a path that is a directory returns 404, and saving over one returns 409, instead of 500. Deleting an empty directory no longer removes it. The template editor gets the same answers when it reads or saves a template.
 - **The settings of two plugins no longer mix.** When you opened another plugin before the settings of the first had arrived, the page could show the settings of the first and save them for the second. An edit just before the switch could validate the wrong plugin or block the save button of the other one. Edits that you make while a save is running now stay marked as unsaved.
````


## Human review

A person reviews the wording of the new entries in `CHANGELOG.md`; no test checks it.

## Risks / Trade-offs

- [Somebody uses another script inside the container] → none of them can work there without a checkout or development dependencies.
