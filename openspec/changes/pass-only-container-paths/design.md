# Design

## Context

- The defaults in `writer/lib/config.ts` and the paths of the image give `/app/themes`, `/app/playground/_prompts/system.md`, `/app/playground/_logs/audit.jsonl` and `/app/playground/_logs/llm.jsonl`. The working directory in the container is `/app`, so a relative path below `playground/` leads to the mounted directory.
- An empty `LOG_FILE` or `LLM_LOG_FILE` turns the log off. The script therefore has to pass the full default instead of an empty value.
- `podman` does not remove quotes from the values of an env file.
- `makeTempDir()` and `makeTempDirSync()` are used by more than 60 test files. Many of them do not remove the directory. `bun test --isolate`, which `test:backend` uses, loads the harness anew for each file.

## Goals / Non-Goals

**Goals:** the container gets only paths that it has.

**Non-Goals:**

- Mounting the directories of the host that these variables name.
- Relative paths that lead out of the project, such as `../themes`.
- Other variables in `.env`.
- Removing the `finally` blocks of tests that clean up themselves.
- A release. The entries stay in the section `[Unreleased]`.

## Decisions

**Replace only absolute paths outside of `/app/`.** A relative path may be intended, above all for `PROMPT_FILE`. A path below `/app/` was written for the container.

**Tell the user.** Otherwise it would be hard to find out why the own theme is missing.

**Read the four lines with `sed`.** The script must not execute `.env`, and it prints no value from it.

**Remove the directories in the harness.** One `afterAll` replaces the clean-up in many files, also in future ones. A directory that a test has removed is no error.

### Human review

A maintainer reads these texts:

- The entries in `CHANGELOG.md`: they describe effects, not the implementation.
- `docs/contributing/cli-scripts.md`, the row `podman-build-run.sh`. It follows the skills `writing-style-guideline` and `chinese-content-writing-guideline`.

### Patch: tests

````diff
diff --git a/reader-src/src/composables/__tests__/useAuth.test.ts b/reader-src/src/composables/__tests__/useAuth.test.ts
index df9fde9..4d6106e 100644
--- a/reader-src/src/composables/__tests__/useAuth.test.ts
+++ b/reader-src/src/composables/__tests__/useAuth.test.ts
@@ -46,6 +46,16 @@ describe("useAuth", () => {
     expect(auth.passphrase.value).toBe("secret123");
   });
 
+  it("verify() asks the server with the passphrase in the header", async () => {
+    const auth = await getUseAuth();
+    await auth.verify("secret123");
+    expect(fetch).toHaveBeenCalledTimes(1);
+    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
+    expect(url).toBe("/api/auth/verify");
+    expect(init?.method ?? "GET").toBe("GET");
+    expect(new Headers(init?.headers).get("X-Passphrase")).toBe("secret123");
+  });
+
   it("verify() saves passphrase to sessionStorage", async () => {
     mockFetch(200);
     const auth = await getUseAuth();
diff --git a/scripts/__tests__/shell-scripts_test.ts b/scripts/__tests__/shell-scripts_test.ts
index dca7261..a52e09b 100644
--- a/scripts/__tests__/shell-scripts_test.ts
+++ b/scripts/__tests__/shell-scripts_test.ts
@@ -95,17 +95,20 @@ test("serve.sh starts the checkout it belongs to", async (t) => {
   }
 });
 
-test("podman-build-run.sh keeps the paths and the port of the container", async () => {
-  const { root, run } = await makeCheckout("podman-build-run.sh", {
-    bun: "",
-    sleep: "",
-    podman: `case "$1" in
+const PODMAN_STUBS = {
+  bun: "",
+  sleep: "",
+  podman: `case "$1" in
   run) printf '%s\\n' "$@" >"\${0%/*}/run-args" ;;
   logs) echo "Plugins loaded" ;;
 esac`,
-  });
+};
+
+test("podman-build-run.sh keeps the paths and the port of the container", async () => {
+  const { root, project, run } = await makeCheckout("podman-build-run.sh", PODMAN_STUBS);
   try {
     await fs.mkdir(join(root, "HeartReverie_Plugins"));
+    await fs.writeFile(join(project, ".env"), "");
     assertEquals(run({ PORT: "9001" }).status, 0);
     const args = (await fs.readFile(join(root, "bin", "run-args"), "utf8")).split("\n");
     const env = args.filter((_, i) => args[i - 1] === "-e");
@@ -125,3 +128,31 @@ esac`,
     await fs.rm(root, { recursive: true });
   }
 });
+
+test("podman-build-run.sh replaces the absolute host paths of .env", async () => {
+  const { root, project, run } = await makeCheckout("podman-build-run.sh", PODMAN_STUBS);
+  try {
+    await fs.mkdir(join(root, "HeartReverie_Plugins"));
+    await fs.writeFile(
+      join(project, ".env"),
+      [
+        "THEME_DIR=/home/user/themes",
+        "PROMPT_FILE=playground/_prompts/night.md",
+        "LOG_FILE='/var/log/audit.jsonl'",
+        "LLM_LOG_FILE=/app/playground/llm.jsonl",
+        "# LLM_LOG_FILE=/var/log/llm.jsonl",
+      ].join("\n"),
+    );
+    const { status, stdout } = run();
+    assertEquals(status, 0);
+    const args = (await fs.readFile(join(root, "bin", "run-args"), "utf8")).split("\n");
+    const env = args.filter((_, i) => args[i - 1] === "-e");
+    assertEquals(
+      env.filter((entry) => !PATHS.includes(entry.split("=")[0] ?? "")),
+      ["THEME_DIR=/app/themes", "LOG_FILE=/app/playground/_logs/audit.jsonl"],
+    );
+    assertMatch(stdout, /THEME_DIR=/);
+  } finally {
+    await fs.rm(root, { recursive: true });
+  }
+});
diff --git a/tests/_support/harness.ts b/tests/_support/harness.ts
index 202060b..a31f542 100644
--- a/tests/_support/harness.ts
+++ b/tests/_support/harness.ts
@@ -9,7 +9,7 @@ import { mkdtempSync } from "node:fs";
 import { constants, tmpdir } from "node:os";
 import { sep } from "node:path";
 import process from "node:process";
-import { test as bunTest } from "bun:test";
+import { afterAll, test as bunTest } from "bun:test";
 
 export interface TestContext {
   readonly name: string;
@@ -108,13 +108,24 @@ export const test: TestFunction = (
 // Not `join()`: it would drop the separator for an empty prefix.
 const tempPrefix = (prefix = "test-") => `${tmpdir()}${sep}${prefix}`;
 
-/** Creates a new directory in the system's temporary directory. */
-export function makeTempDir(options?: { prefix?: string }): Promise<string> {
-  return fs.mkdtemp(tempPrefix(options?.prefix));
+const tempDirs: string[] = [];
+
+// Runs once per test file, because `bun test --isolate` loads this module for each of them.
+afterAll(async () => {
+  for (const dir of tempDirs) await fs.rm(dir, { recursive: true, force: true });
+});
+
+/** Creates a new directory, which is removed after the last test of the file. */
+export async function makeTempDir(options?: { prefix?: string }): Promise<string> {
+  const dir = await fs.mkdtemp(tempPrefix(options?.prefix));
+  tempDirs.push(dir);
+  return dir;
 }
 
 export function makeTempDirSync(options?: { prefix?: string }): string {
-  return mkdtempSync(tempPrefix(options?.prefix));
+  const dir = mkdtempSync(tempPrefix(options?.prefix));
+  tempDirs.push(dir);
+  return dir;
 }
 
 export interface ScriptResult {
diff --git a/tests/writer/lib/harness_test.ts b/tests/writer/lib/harness_test.ts
index ba1dcc5..ed63125 100644
--- a/tests/writer/lib/harness_test.ts
+++ b/tests/writer/lib/harness_test.ts
@@ -175,3 +175,24 @@ process.exit(3);
     assert.match(result.stderr, /to stderr/);
   });
 });
+
+test("temporary directories are removed after the tests of a file", async () => {
+  await withTempDir(async (dir) => {
+    const list = join(dir, "list");
+    const { status, output } = await runFixture(
+      dir,
+      `import fs from "node:fs/promises";
+import { makeTempDir, makeTempDirSync } from ${JSON.stringify(HARNESS_URL)};
+test("fixture", async () => {
+  const dirs = [await makeTempDir(), makeTempDirSync()];
+  await fs.writeFile(dirs[0] + "/file", "");
+  await fs.writeFile(${JSON.stringify(list)}, dirs.join("\\n"));
+});
+`,
+    );
+    assert.equal(status, 0, output);
+    for (const created of (await fs.readFile(list, "utf8")).split("\n")) {
+      await assert.rejects(fs.stat(created), { code: "ENOENT" });
+    }
+  });
+});
````

### Patch: code

````diff
diff --git a/docs/contributing/cli-scripts.md b/docs/contributing/cli-scripts.md
index ddbd402..b3ba832 100644
--- a/docs/contributing/cli-scripts.md
+++ b/docs/contributing/cli-scripts.md
@@ -6,7 +6,7 @@
 |------|------|------|
 | `serve.sh` | shell | 以 Bun 啟動後端服務於 `localhost:8080`，可用參數或環境變數 `PORT` 指定其他連接埠。預設載入主專案同一層的 `HeartReverie_Plugins`；要改用其他目錄時，請在執行前以絕對路徑設定環境變數 `PLUGIN_DIR`、`PLAYGROUND_DIR` 或 `READER_DIR`。這四個變數寫在 `.env` 裡不會影響此腳本 |
 | `serve-docs.sh` | shell | 以 docsify-cli 啟動文件預覽於 `localhost:3001`，自動 watch 變更 |
-| `podman-build-run.sh` | shell | 重建核心映像檔與外掛映像檔，並啟動 `heartreverie` 容器，整合測試流程依此啟動。需要 Linux 主機、Podman、Bun、主專案的 `.env`，以及放在主專案同一層的 `HeartReverie_Plugins`。容器不採用 `.env` 中的 `PORT`、`PLAYGROUND_DIR`、`READER_DIR` 與 `PLUGIN_DIR`；若要改變主機上的連接埠，請在執行前設定環境變數 `PORT` |
+| `podman-build-run.sh` | shell | 重建核心映像檔與外掛映像檔，並啟動 `heartreverie` 容器，整合測試流程依此啟動。需要 Linux 主機、Podman、Bun、主專案的 `.env`，以及放在主專案同一層的 `HeartReverie_Plugins`。容器不採用 `.env` 中的 `PORT`、`PLAYGROUND_DIR`、`READER_DIR` 與 `PLUGIN_DIR`。`THEME_DIR`、`PROMPT_FILE`、`LOG_FILE` 與 `LLM_LOG_FILE` 若指向主機的絕對路徑，容器會改用自己的預設路徑，並在執行時顯示提示；專案內的相對路徑照常採用，例如 `playground/_prompts/night.md`。若要改變主機上的連接埠，請在執行前設定環境變數 `PORT` |
 | `sync-playground.sh` | shell | 在本機的 `playground/` 與 Kubernetes Pod 之間同步故事資料 |
 | `coverage.ts` | Bun | 合併後端與前端的 lcov 報告、輸出行覆蓋率摘要，並檢查是否高於門檻 |
 | `check-vento-helpers.ts` | Bun | 校驗 `VENTO_HELPERS` 常數與後端註冊的 filter 一致 |
diff --git a/scripts/podman-build-run.sh b/scripts/podman-build-run.sh
index d82b7e7..d3b3768 100755
--- a/scripts/podman-build-run.sh
+++ b/scripts/podman-build-run.sh
@@ -19,6 +19,23 @@ if ! command -v bun >/dev/null 2>&1; then
   exit 1
 fi
 
+# The other paths in .env may point below playground/, which works in both
+# places. An absolute path of the host does not exist in the container, so the
+# default of the container replaces it.
+CONTAINER_PATHS=()
+for entry in \
+  THEME_DIR=/app/themes \
+  PROMPT_FILE=/app/playground/_prompts/system.md \
+  LOG_FILE=/app/playground/_logs/audit.jsonl \
+  LLM_LOG_FILE=/app/playground/_logs/llm.jsonl; do
+  name="${entry%%=*}"
+  value="$(sed -nE "s/^[[:space:]]*$name=[\"']?//p" "$PROJECT_DIR/.env" | tail -n 1)"
+  if [[ "$value" == /* && "$value" != /app/* ]]; then
+    echo "⚠️ The container uses $entry, because the path in .env exists only on the host"
+    CONTAINER_PATHS+=(-e "$entry")
+  fi
+done
+
 echo "=== Building base image: $BASE_IMAGE ==="
 podman build --jobs 0 -t "$BASE_IMAGE" "$PROJECT_DIR"
 
@@ -55,6 +72,7 @@ podman run -d \
   -e PLAYGROUND_DIR=/app/playground \
   -e READER_DIR=/app/reader-dist \
   -e PLUGIN_DIR=/app/external-plugins \
+  "${CONTAINER_PATHS[@]}" \
   -v "$PROJECT_DIR/playground:/app/playground:z" \
   -v "$PROJECT_DIR/plugins:/app/plugins:z" \
   -v "$PLUGINS_DIR:/app/external-plugins:z" \
````

### Patch: changelog

````diff
diff --git a/CHANGELOG.md b/CHANGELOG.md
index 5209099..e92e0e3 100644
--- a/CHANGELOG.md
+++ b/CHANGELOG.md
@@ -38,19 +38,23 @@ and this project adheres to [Semantic Versioning](https://semver.org/).
 - **BREAKING: the engine no longer provides or downloads packages for backend plugins.** A plugin that imports packages needs its own `package.json` and has to be installed with `bun install` in its directory, or in a directory above it. `jsr:` and `npm:` specifiers still work, but only for installed packages, and the version in the specifier is ignored; if the plugin has no copy, the engine's own one is used when it has the package. Bare names such as `@std/path` or `@std/yaml` are no longer mapped by the engine and only resolve from the plugin's location. `@std/path`, `@std/crypto` and `@std/dotenv` are not part of the engine at all; `node:path` and `node:crypto` cover most uses.
 - **Plugin routes see less in `c.env`.** For the peer address it holds only `remoteAddr.hostname`; the port, the transport and `completed` are gone.
 - **Requests from backend plugins end after about six minutes without data.** Bun's `fetch` aborts a request that receives nothing for that long with a `TimeoutError`; Deno has no such limit. The engine turns the limit off for its own model requests, but not for requests that a plugin sends. If your plugin calls a slower service, such as image generation, pass `timeout: false` together with your own limit, for example `signal: AbortSignal.timeout(15 * 60 * 1000)`.
-- **BREAKING: strip-tag patterns follow their own flags.** The reader, the prompt and the story export used to match every pattern in `promptStripTags` and `displayStripTags` without regard to letter case, whatever its flags said, and `m` and `s` had no effect. Now the flags `i`, `m` and `s` apply to the pattern that declares them. A pattern without `i` is therefore case-sensitive: `/<Task>.*?<\/Task>/g` in your own plugin no longer removes `<task>`, and `/<Task>.*?<\/Task>/gi` still does. A pattern with another or a repeated flag is skipped with a warning. Plain tag names still ignore case.
+- **BREAKING: strip-tag patterns follow their own flags.** The reader, the prompt and the story export used to match every pattern in `promptStripTags` and `displayStripTags` without regard to letter case, whatever its flags said, and `m` and `s` had no effect. Now the flags `i`, `m` and `s` apply to the pattern that declares them. A pattern without `i` is therefore case-sensitive: `/<Task>.*?<\/Task>/g` in your own plugin no longer removes `<task>`, and `/<Task>.*?<\/Task>/gi` still does. A pattern with another or a repeated flag, or with a numbered back-reference such as `\1`, is skipped with a warning; use a named group instead. Plain tag names still ignore case.
 - **Ten colour and font properties no longer have an effect in themes.** The plugin settings page, the template editor and the code editor used to read `bg-warning`, `border-warning`, `text-warning`, the same three names for `info` and `error`, and `font-monospace`. No built-in theme declares them, and the pages now use the fixed values that were visible before. If your own theme declares one of these names, it loses that effect.
 - **The container image contains only the script that it can run.** `bun run introspect:hooks` still works inside the container; the development scripts in `/app/scripts/` are gone. Run those from a checkout.
 
 ### Fixed
 
 - **The connection no longer breaks after one minute.** The server closed the WebSocket 60 seconds after you opened a story, and a generation that took longer than a minute could be cut off in the middle. An open story, a running generation or a running plugin action now keeps the connection. A connection without any of these is still closed after 60 seconds.
-- **Plugin settings survive a failed save.** An error used to replace the whole form, together with your edits. It now appears as a notification, also when you have already left the page, and the edits stay. Resetting the form clears its validation messages, and a late answer no longer brings back an error of the discarded edit.
+- **Plugin settings survive a failed save.** An error used to replace the whole form, together with your edits. It now appears as a notification, also when you have already left the page, and the edits stay. You also get a message when the saved settings cannot be loaded; before, resetting the form then did nothing, and opening the page showed an empty form. Resetting the form clears its validation messages, and a late answer no longer brings back an error of the discarded edit.
 - **Actions in plugin settings load the option lists again.** With `reloadOptionsOnSuccess`, a plugin asks for the options of its fields to be fetched again after a successful action, such as a connection test. Since the redesign of the settings form this did nothing. Your edits stay.
+- **Plugin settings show a saved choice that is no longer offered.** In a menu or a list of checkboxes, a value that was missing from the loaded options, such as a deleted model, was invisible but still in use. It now stays visible, so you can remove or replace it.
+- **The chat tells you why a prompt template fails.** When the template could not be rendered, sending, resending and continuing only showed 「發送失敗」 or a similar message. The reason now appears below it, where known with the line and a suggestion.
+- **The template editor reports fewer false problems.** It no longer reports a missing lore tag, a name that the template tests with `if`, or a name in a comment as an unknown variable. It now does report `chapter_number` outside a plugin fragment, because no other template receives it.
+- **The settings of a built-in plugin follow its own schema.** When an external plugin of the same name was refused because of its `hooks`, the built-in plugin stayed loaded, but its settings could follow the schema version of the refused plugin and then not be saved. The opposite mix-up, after an external plugin had replaced a built-in one, is also fixed.
 - **One faulty strip-tag pattern no longer breaks the others.** A pattern that refers to a named group it does not contain, such as `\k<tag>` without `(?<tag>…)`, made all patterns fail as soon as another one had a named group. It is now skipped with a warning.
 - **The template editor saves a prompt file whose name contains a backslash.** With such a `PROMPT_FILE`, saving failed with an error.
 - **The documentation names the directory from which the default prompt reads characters.** The page about the lore codex used `_lore/characters/`, but the shipped `system.md` reads `lore_character`. If you followed the page, your characters may be missing from the default prompt. Add the tag `character` to these passages, or rename the directory to `_lore/character/`. If your own template reads `lore_characters`, change that name after renaming the directory.
-- **`scripts/podman-build-run.sh` ignores the port and the main directories from `.env`.** `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` describe the host, but their values used to reach the container. The server then stopped at startup, could not be reached, or ran without the external plugins. The script now sets the values of the container.
+- **`scripts/podman-build-run.sh` ignores the port and the main directories from `.env`.** `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` describe the host, but their values used to reach the container. The server then stopped at startup, could not be reached, or ran without the external plugins. The script now sets the values of the container. It also replaces absolute host paths in `THEME_DIR`, `PROMPT_FILE`, `LOG_FILE` and `LLM_LOG_FILE` with the default paths of the container and tells you so.
 - **Saving works for files that another user ID owns, as long as the server may write them.** When a lore passage or the prompt template had been created under another user ID, as can happen on OpenShift, saving it failed with an error, because only the owner may change the permissions of a file. Version 0.14.0 also left the file empty. The text is now saved, and the server logs a warning if it cannot set the permissions to 664.
 - **Lore requests for a directory get a clear answer.** Reading or deleting a path that is a directory returns 404, and saving over one returns 409, instead of 500. Deleting an empty directory no longer removes it. The template editor gets the same answers when it reads or saves a template.
 - **The settings of two plugins no longer mix.** When you opened another plugin before the settings of the first had arrived, the page could show the settings of the first and save them for the second. An edit just before the switch could validate the wrong plugin or block the save button of the other one. Edits that you make while a save is running now stay marked as unsaved.
````
