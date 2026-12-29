# Design

## Context

- The defaults in `writer/lib/config.ts` and the paths of the image give `/app/themes`, `/app/playground/_prompts/system.md`, `/app/playground/_logs/audit.jsonl` and `/app/playground/_logs/llm.jsonl`. The working directory in the container is `/app`, so a relative path below `playground/` leads to the mounted directory.
- An empty `LOG_FILE` or `LLM_LOG_FILE` turns the log off. The script therefore has to pass the full default instead of an empty value.
- `podman` does not remove quotes from the values of an env file, nor spaces before them. The server on the host does both.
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

**Replace only absolute paths outside of `/app/` and `/dev/`.** A relative path may be intended, above all for `PROMPT_FILE`. A path below `/app/` was written for the container, and an unquoted `/dev/null` turns a log off in both places; replacing it would turn the log on. Quotes and spaces before an absolute path do not hide it. In front of a relative path they still reach the container, so the documentation asks to leave the quotes out.

**Tell the user.** Otherwise it would be hard to find out why the own theme is missing. The notice comes after the builds, whose output would hide it, and before the old container is removed, because the check fails without `.env`.

**Read the four lines with `sed`.** The script must not execute `.env`, and it prints no value from it.

**Remove the directories in the harness.** One `afterAll` replaces the clean-up in many files, also in future ones. A directory that a test has removed is no error. The harness stores the real path of each directory and keeps the directory open. It removes only what still has the same device and inode number, and the open directory keeps the file system from giving that number away. With the path alone, a relative `TMPDIR` and a changed working directory, or another directory at the same path, would lead to the removal of something that the harness did not create. `makeTempDir()` creates the directory synchronously, so that nothing changes before it is recorded. A failed removal does not stop the others and fails the run.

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
index dca7261..804cb8b 100644
--- a/scripts/__tests__/shell-scripts_test.ts
+++ b/scripts/__tests__/shell-scripts_test.ts
@@ -95,17 +95,21 @@ test("serve.sh starts the checkout it belongs to", async (t) => {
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
+  podman: `printf '%s\\n' "$1" >>"\${0%/*}/calls"
+case "$1" in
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
@@ -125,3 +129,61 @@ esac`,
     await fs.rm(root, { recursive: true });
   }
 });
+
+test("podman-build-run.sh replaces the absolute host paths of .env", async (t) => {
+  const { root, project, run } = await makeCheckout("podman-build-run.sh", PODMAN_STUBS);
+  /** Runs the script with these lines in `.env` and returns the paths that it sets. */
+  const pathsFor = async (...lines: string[]) => {
+    await fs.writeFile(join(project, ".env"), lines.join("\n"));
+    const { status, stdout, stderr } = run();
+    assertEquals(status, 0, stderr);
+    const args = (await fs.readFile(join(root, "bin", "run-args"), "utf8")).split("\n");
+    const env = args.slice(args.indexOf("--env-file")).filter((_, i, a) => a[i - 1] === "-e");
+    const paths = env.filter((entry) => !PATHS.includes(entry.split("=")[0] ?? ""));
+    // The notice names each variable that is replaced, and nothing prints a value of `.env`.
+    assertEquals(stdout.match(/\w+=\/app\/[^\s,]+/g) ?? [], paths);
+    assertEquals(stdout.includes("/home/user"), false);
+    return paths;
+  };
+  try {
+    await fs.mkdir(join(root, "HeartReverie_Plugins"));
+
+    await t.step("an absolute path becomes the default of the container", async () => {
+      const paths = await pathsFor(
+        "THEME_DIR=/home/user/themes",
+        "PROMPT_FILE='/home/user/night.md'",
+        "LOG_FILE= /home/user/audit.jsonl",
+        "LLM_LOG_FILE=playground/llm.jsonl",
+        '  LLM_LOG_FILE="/home/user/llm.jsonl"',
+      );
+      assertEquals(paths, [
+        "THEME_DIR=/app/themes",
+        "PROMPT_FILE=/app/playground/_prompts/system.md",
+        "LOG_FILE=/app/playground/_logs/audit.jsonl",
+        "LLM_LOG_FILE=/app/playground/_logs/llm.jsonl",
+      ]);
+    });
+
+    await t.step("the container keeps every other value", async () => {
+      const paths = await pathsFor(
+        "THEME_DIR=/app/playground/themes",
+        "PROMPT_FILE=playground/_prompts/night.md",
+        "LOG_FILE=/home/user/audit.jsonl",
+        "LOG_FILE=",
+        "LLM_LOG_FILE=/dev/null",
+        "# LLM_LOG_FILE=/home/user/llm.jsonl",
+        "MY_THEME_DIR=/home/user/themes",
+      );
+      assertEquals(paths, []);
+    });
+
+    await t.step("a missing .env stops the script before it touches the container", async () => {
+      await fs.rm(join(project, ".env"));
+      await fs.rm(join(root, "bin", "calls"));
+      assertEquals(run().status === 0, false);
+      assertEquals(await fs.readFile(join(root, "bin", "calls"), "utf8"), "build\nbuild\n");
+    });
+  } finally {
+    await fs.rm(root, { recursive: true });
+  }
+});
diff --git a/tests/_support/harness.ts b/tests/_support/harness.ts
index 202060b..43b0444 100644
--- a/tests/_support/harness.ts
+++ b/tests/_support/harness.ts
@@ -5,11 +5,11 @@
 
 import { spawn } from "node:child_process";
 import fs from "node:fs/promises";
-import { mkdtempSync } from "node:fs";
+import { closeSync, fstatSync, lstatSync, mkdtempSync, openSync, realpathSync } from "node:fs";
 import { constants, tmpdir } from "node:os";
 import { sep } from "node:path";
 import process from "node:process";
-import { test as bunTest } from "bun:test";
+import { afterAll, test as bunTest } from "bun:test";
 
 export interface TestContext {
   readonly name: string;
@@ -108,13 +108,47 @@ export const test: TestFunction = (
 // Not `join()`: it would drop the separator for an empty prefix.
 const tempPrefix = (prefix = "test-") => `${tmpdir()}${sep}${prefix}`;
 
-/** Creates a new directory in the system's temporary directory. */
-export function makeTempDir(options?: { prefix?: string }): Promise<string> {
-  return fs.mkdtemp(tempPrefix(options?.prefix));
+/**
+ * The directories to remove, by path. Each one stays open, so that the file system cannot give its
+ * inode number to another file or directory.
+ */
+const tempDirs = new Map<string, number>();
+
+/** Whether the directory at `path` is still the one that is open as `fd`. */
+function isSameDirectory(path: string, fd: number): boolean {
+  const found = lstatSync(path, { bigint: true, throwIfNoEntry: false });
+  const created = fstatSync(fd, { bigint: true });
+  return found?.dev === created.dev && found.ino === created.ino;
 }
 
+// Runs once per test file, because `bun test --isolate` loads this module for each of them.
+afterAll(async () => {
+  const errors: unknown[] = [];
+  for (const [dir, fd] of tempDirs) {
+    try {
+      // Leave alone what a test has put in the place of the directory.
+      if (isSameDirectory(dir, fd)) await fs.rm(dir, { recursive: true });
+    } catch (error) {
+      errors.push(error);
+    } finally {
+      closeSync(fd);
+    }
+  }
+  if (errors.length > 0) throw new AggregateError(errors, "temporary directories remain");
+});
+
+/** Creates a new directory, which is removed after the last test of the file. */
 export function makeTempDirSync(options?: { prefix?: string }): string {
-  return mkdtempSync(tempPrefix(options?.prefix));
+  const dir = mkdtempSync(tempPrefix(options?.prefix));
+  // The real path stays right when a test changes the working directory or a link in `TMPDIR`.
+  const path = realpathSync(dir);
+  tempDirs.set(path, openSync(path, "r"));
+  return dir;
+}
+
+/** Like {@link makeTempDirSync}. Nothing can change `TMPDIR` before the directory is recorded. */
+export async function makeTempDir(options?: { prefix?: string }): Promise<string> {
+  return makeTempDirSync(options);
 }
 
 export interface ScriptResult {
diff --git a/tests/writer/lib/harness_test.ts b/tests/writer/lib/harness_test.ts
index ba1dcc5..5dbe4ae 100644
--- a/tests/writer/lib/harness_test.ts
+++ b/tests/writer/lib/harness_test.ts
@@ -175,3 +175,122 @@ process.exit(3);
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
+
+test("the removal of temporary directories spares everything else", async () => {
+  await withTempDir(async (dir) => {
+    // The fixture prints the paths that have to be gone and the ones that have to stay.
+    const { status, output } = await runFixture(
+      dir,
+      `import fs from "node:fs/promises";
+import { basename, join } from "node:path";
+import process from "node:process";
+import { makeTempDir, makeTempDirSync } from ${JSON.stringify(HARNESS_URL)};
+const at = (...names) => join(${JSON.stringify(dir)}, ...names);
+const gone = [], kept = [];
+async function put(...names) {
+  await fs.mkdir(at(...names), { recursive: true });
+  await fs.writeFile(at(...names, "file"), "");
+  kept.push(at(...names, "file"));
+}
+test("fixture", async () => {
+  await put("outside");
+  await put("tmp");
+  await put("other-tmp");
+
+  // A link in TMPDIR that later leads to a directory with the same content.
+  await fs.symlink(at("tmp"), at("link"));
+  process.env.TMPDIR = at("link");
+  const linked = basename(await makeTempDir());
+  gone.push(at("tmp", linked));
+  await fs.unlink(at("link"));
+  await fs.symlink(at("other-tmp"), at("link"));
+  await put("other-tmp", linked);
+
+  process.env.TMPDIR = at("tmp");
+  const withLink = makeTempDirSync();
+  await fs.symlink(at("outside"), join(withLink, "link"));
+  gone.push(withLink);
+
+  const becameLink = makeTempDirSync();
+  await fs.rmdir(becameLink);
+  await fs.symlink(at("outside"), becameLink);
+  kept.push(becameLink);
+
+  const replaced = basename(makeTempDirSync());
+  await fs.rmdir(at("tmp", replaced));
+  await put("tmp", replaced);
+
+  // A parent that becomes a link to a directory with the same content.
+  await fs.mkdir(at("parent"));
+  process.env.TMPDIR = at("parent");
+  const nested = basename(makeTempDirSync());
+  await fs.rename(at("parent"), at("moved"));
+  await put("decoy", nested);
+  await fs.symlink(at("decoy"), at("parent"));
+
+  // A relative TMPDIR, also when the working directory changes while the directory is created.
+  process.env.TMPDIR = "tmp";
+  const created = makeTempDir();
+  await put("cwd", "tmp");
+  process.chdir(at("cwd"));
+  const relative = basename(await created);
+  gone.push(at("tmp", relative));
+  await put("cwd", "tmp", relative);
+
+  await fs.writeFile(${JSON.stringify(join(dir, "result"))}, JSON.stringify({ gone, kept }));
+});
+`,
+    );
+    assert.equal(status, 0, output);
+    const { gone, kept } = JSON.parse(await fs.readFile(join(dir, "result"), "utf8"));
+    assert.equal(gone.length, 3);
+    for (const path of gone) await assert.rejects(fs.lstat(path), { code: "ENOENT" }, path);
+    for (const path of kept) await fs.lstat(path);
+  });
+});
+
+test("a temporary directory that cannot be removed fails the run but not the clean-up", async () => {
+  await withTempDir(async (dir) => {
+    const list = join(dir, "list");
+    const { status, output } = await runFixture(
+      dir,
+      `import fs from "node:fs/promises";
+import { makeTempDirSync } from ${JSON.stringify(HARNESS_URL)};
+test("fixture", async () => {
+  process.env.TMPDIR = await fs.realpath(${JSON.stringify(dir)});
+  const dirs = [makeTempDirSync(), makeTempDirSync()];
+  await fs.writeFile(${JSON.stringify(list)}, dirs.join("\\n"));
+  const rm = fs.rm;
+  fs.rm = (path, options) =>
+    path === dirs[0] ? Promise.reject(new Error("still in use")) : rm(path, options);
+});
+`,
+    );
+    assert.notEqual(status, 0);
+    assert.match(output, /still in use/);
+    const [stuck, removed] = (await fs.readFile(list, "utf8")).split("\n");
+    await fs.stat(stuck!);
+    await assert.rejects(fs.stat(removed!), { code: "ENOENT" });
+  });
+});
````

### Patch: code

````diff
diff --git a/docs/contributing/cli-scripts.md b/docs/contributing/cli-scripts.md
index ddbd402..6a377ee 100644
--- a/docs/contributing/cli-scripts.md
+++ b/docs/contributing/cli-scripts.md
@@ -6,7 +6,7 @@
 |------|------|------|
 | `serve.sh` | shell | 以 Bun 啟動後端服務於 `localhost:8080`，可用參數或環境變數 `PORT` 指定其他連接埠。預設載入主專案同一層的 `HeartReverie_Plugins`；要改用其他目錄時，請在執行前以絕對路徑設定環境變數 `PLUGIN_DIR`、`PLAYGROUND_DIR` 或 `READER_DIR`。這四個變數寫在 `.env` 裡不會影響此腳本 |
 | `serve-docs.sh` | shell | 以 docsify-cli 啟動文件預覽於 `localhost:3001`，自動 watch 變更 |
-| `podman-build-run.sh` | shell | 重建核心映像檔與外掛映像檔，並啟動 `heartreverie` 容器，整合測試流程依此啟動。需要 Linux 主機、Podman、Bun、主專案的 `.env`，以及放在主專案同一層的 `HeartReverie_Plugins`。容器不採用 `.env` 中的 `PORT`、`PLAYGROUND_DIR`、`READER_DIR` 與 `PLUGIN_DIR`；若要改變主機上的連接埠，請在執行前設定環境變數 `PORT` |
+| `podman-build-run.sh` | shell | 重建核心映像檔與外掛映像檔，並啟動 `heartreverie` 容器，整合測試流程依此啟動。需要 Linux 主機、Podman、Bun、主專案的 `.env`，以及放在主專案同一層的 `HeartReverie_Plugins`。容器不採用 `.env` 中的 `PORT`、`PLAYGROUND_DIR`、`READER_DIR` 與 `PLUGIN_DIR`。`THEME_DIR`、`PROMPT_FILE`、`LOG_FILE` 或 `LLM_LOG_FILE` 若是主機的絕對路徑，腳本會改用容器的預設路徑並顯示提示。相對路徑會原樣傳入容器；要讀寫主機上的檔案時，請使用 `playground/` 之下的路徑，例如 `playground/_prompts/night.md`。Podman 不會移除引號，請勿替路徑加上引號。若要改變主機上的連接埠，請在執行前設定環境變數 `PORT` |
 | `sync-playground.sh` | shell | 在本機的 `playground/` 與 Kubernetes Pod 之間同步故事資料 |
 | `coverage.ts` | Bun | 合併後端與前端的 lcov 報告、輸出行覆蓋率摘要，並檢查是否高於門檻 |
 | `check-vento-helpers.ts` | Bun | 校驗 `VENTO_HELPERS` 常數與後端註冊的 filter 一致 |
diff --git a/scripts/podman-build-run.sh b/scripts/podman-build-run.sh
index d82b7e7..3631402 100755
--- a/scripts/podman-build-run.sh
+++ b/scripts/podman-build-run.sh
@@ -32,6 +32,29 @@ echo ""
 echo "=== Installing plugin packages: $PLUGINS_DIR ==="
 (cd "$PLUGINS_DIR" && bun install --frozen-lockfile)
 
+# The other paths in .env may point below playground/, which works in both
+# places. An absolute path of the host does not exist in the container, so the
+# default of the container replaces it. This runs before the old container is
+# removed, because it fails without .env, and after the builds, whose output
+# would hide the notices.
+echo ""
+echo "=== Checking the paths in .env ==="
+CONTAINER_PATHS=()
+for entry in \
+  THEME_DIR=/app/themes \
+  PROMPT_FILE=/app/playground/_prompts/system.md \
+  LOG_FILE=/app/playground/_logs/audit.jsonl \
+  LLM_LOG_FILE=/app/playground/_logs/llm.jsonl; do
+  name="${entry%%=*}"
+  # The last value counts, as for podman. The server on the host ignores the
+  # quotes and the spaces, so a path that has them is in use there.
+  value="$(sed -nE "s/^[[:space:]]*$name=[[:space:]]*[\"'\`]?//p" "$PROJECT_DIR/.env" | tail -n 1)"
+  if [[ "$value" == /* && "$value" != /app/* && "$value" != /dev/* ]]; then
+    echo "⚠️ The container uses $entry, because the path in .env belongs to the host"
+    CONTAINER_PATHS+=(-e "$entry")
+  fi
+done
+
 echo ""
 echo "=== Stopping existing container ==="
 podman rm -f "$CONTAINER_NAME" 2>/dev/null || true
@@ -55,6 +78,7 @@ podman run -d \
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
index 5209099..eb7973b 100644
--- a/CHANGELOG.md
+++ b/CHANGELOG.md
@@ -38,19 +38,23 @@ and this project adheres to [Semantic Versioning](https://semver.org/).
 - **BREAKING: the engine no longer provides or downloads packages for backend plugins.** A plugin that imports packages needs its own `package.json` and has to be installed with `bun install` in its directory, or in a directory above it. `jsr:` and `npm:` specifiers still work, but only for installed packages, and the version in the specifier is ignored; if the plugin has no copy, the engine's own one is used when it has the package. Bare names such as `@std/path` or `@std/yaml` are no longer mapped by the engine and only resolve from the plugin's location. `@std/path`, `@std/crypto` and `@std/dotenv` are not part of the engine at all; `node:path` and `node:crypto` cover most uses.
 - **Plugin routes see less in `c.env`.** For the peer address it holds only `remoteAddr.hostname`; the port, the transport and `completed` are gone.
 - **Requests from backend plugins end after about six minutes without data.** Bun's `fetch` aborts a request that receives nothing for that long with a `TimeoutError`; Deno has no such limit. The engine turns the limit off for its own model requests, but not for requests that a plugin sends. If your plugin calls a slower service, such as image generation, pass `timeout: false` together with your own limit, for example `signal: AbortSignal.timeout(15 * 60 * 1000)`.
-- **BREAKING: strip-tag patterns follow their own flags.** The reader, the prompt and the story export used to match every pattern in `promptStripTags` and `displayStripTags` without regard to letter case, whatever its flags said, and `m` and `s` had no effect. Now the flags `i`, `m` and `s` apply to the pattern that declares them. A pattern without `i` is therefore case-sensitive: `/<Task>.*?<\/Task>/g` in your own plugin no longer removes `<task>`, and `/<Task>.*?<\/Task>/gi` still does. A pattern with another or a repeated flag is skipped with a warning. Plain tag names still ignore case.
+- **BREAKING: strip-tag patterns follow their own flags.** The reader, the prompt and the story export used to match every pattern in `promptStripTags` and `displayStripTags` without regard to letter case, whatever its flags said, and `m` and `s` had no effect. Now the flags `i`, `m` and `s` apply to the pattern that declares them. A pattern without `i` is therefore case-sensitive: `/<Task>.*?<\/Task>/g` in your own plugin no longer removes `<task>`, and `/<Task>.*?<\/Task>/gi` still does. A pattern with another or a repeated flag is skipped with a warning. So is a pattern with a numbered back-reference such as `\1`, even where it used to work; use a named group instead, for example `/<(?<tag>a|b)>[\s\S]*?<\/\k<tag>>/g`. Plain tag names still ignore case.
 - **Ten colour and font properties no longer have an effect in themes.** The plugin settings page, the template editor and the code editor used to read `bg-warning`, `border-warning`, `text-warning`, the same three names for `info` and `error`, and `font-monospace`. No built-in theme declares them, and the pages now use the fixed values that were visible before. If your own theme declares one of these names, it loses that effect.
 - **The container image contains only the script that it can run.** `bun run introspect:hooks` still works inside the container; the development scripts in `/app/scripts/` are gone. Run those from a checkout.
 
 ### Fixed
 
 - **The connection no longer breaks after one minute.** The server closed the WebSocket 60 seconds after you opened a story, and a generation that took longer than a minute could be cut off in the middle. An open story, a running generation or a running plugin action now keeps the connection. A connection without any of these is still closed after 60 seconds.
-- **Plugin settings survive a failed save.** An error used to replace the whole form, together with your edits. It now appears as a notification, also when you have already left the page, and the edits stay. Resetting the form clears its validation messages, and a late answer no longer brings back an error of the discarded edit.
+- **Plugin settings survive a failed save.** An error used to replace the whole form, together with your edits. It now appears as a notification, also when you have already left the page, and the edits stay. When the saved settings cannot be loaded, the page now says so instead of showing an empty form, and a reset that fails for this reason reports it and keeps your edits. Resetting the form clears its validation messages, and a late answer no longer brings back an error of the discarded edit.
 - **Actions in plugin settings load the option lists again.** With `reloadOptionsOnSuccess`, a plugin asks for the options of its fields to be fetched again after a successful action, such as a connection test. Since the redesign of the settings form this did nothing. Your edits stay.
+- **Plugin settings show a saved choice that is no longer offered.** In a menu or a list of checkboxes, a saved value that is missing from the available options, such as a deleted model, was invisible but still in use. It now stays visible until you replace or remove it.
+- **The chat tells you why a prompt template fails.** When the template could not be rendered, sending, resending and continuing only showed 「發送失敗」 or a similar message. A card below the input field now also gives the reason, with the file, the tags that are not allowed, the line and a suggestion where they are known. The file name in this card, which chapters can show as well, is now readable in the light theme.
+- **The template editor reports fewer variables as unknown by mistake.** It no longer warns about a lore tag that the story does not use, unless the name nearly matches an existing one, about a name that the template tests with `if`, or about a name inside a comment. It now does warn about `chapter_number` in the prompt template, because only the fragments of plugins receive this variable.
+- **The settings of a built-in plugin follow its own schema.** When an external plugin of the same name was refused because of its `hooks`, the built-in plugin stayed loaded, but its settings could follow the rules of the refused plugin, for example its schema version, and then not be saved. An external plugin that replaces a built-in one no longer keeps the settings rules of that one either.
 - **One faulty strip-tag pattern no longer breaks the others.** A pattern that refers to a named group it does not contain, such as `\k<tag>` without `(?<tag>…)`, made all patterns fail as soon as another one had a named group. It is now skipped with a warning.
 - **The template editor saves a prompt file whose name contains a backslash.** With such a `PROMPT_FILE`, saving failed with an error.
 - **The documentation names the directory from which the default prompt reads characters.** The page about the lore codex used `_lore/characters/`, but the shipped `system.md` reads `lore_character`. If you followed the page, your characters may be missing from the default prompt. Add the tag `character` to these passages, or rename the directory to `_lore/character/`. If your own template reads `lore_characters`, change that name after renaming the directory.
-- **`scripts/podman-build-run.sh` ignores the port and the main directories from `.env`.** `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` describe the host, but their values used to reach the container. The server then stopped at startup, could not be reached, or ran without the external plugins. The script now sets the values of the container.
+- **`scripts/podman-build-run.sh` ignores the port and the main directories from `.env`.** `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` describe the host, but their values used to reach the container. The server then stopped at startup, could not be reached, or ran without the external plugins. The script now sets the values of the container. It also replaces absolute host paths in `THEME_DIR`, `PROMPT_FILE`, `LOG_FILE` and `LLM_LOG_FILE` with the default paths of the container and tells you so.
 - **Saving works for files that another user ID owns, as long as the server may write them.** When a lore passage or the prompt template had been created under another user ID, as can happen on OpenShift, saving it failed with an error, because only the owner may change the permissions of a file. Version 0.14.0 also left the file empty. The text is now saved, and the server logs a warning if it cannot set the permissions to 664.
 - **Lore requests for a directory get a clear answer.** Reading or deleting a path that is a directory returns 404, and saving over one returns 409, instead of 500. Deleting an empty directory no longer removes it. The template editor gets the same answers when it reads or saves a template.
 - **The settings of two plugins no longer mix.** When you opened another plugin before the settings of the first had arrived, the page could show the settings of the first and save them for the second. An edit just before the switch could validate the wrong plugin or block the save button of the other one. Edits that you make while a save is running now stay marked as unsaved.
````
