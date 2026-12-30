# Design

## Context

Facts, measured with an inotify watch on `playground/` during `bun run test:backend`:

- `writer/lib/config.ts` reads `PLAYGROUND_DIR` once, when it is imported, and falls back to `<checkout>/playground`. A test that imports the constant therefore works on the real data. `template_test.ts` ("lore Vento rendering") does so.
- `introspect-hooks_test.ts` calls `runScript()` without `cwd`. The child inherits the checkout as its working directory. Its log paths are relative, and `writer/runtime/load-env.ts` reads `.env` from there.
- No other test file touches the directory.
- `bunfig.toml` can name modules in `[test] preload`. With `--isolate`, Bun runs them again before every test file, and an `afterAll()` in them runs after every test file.

## Goals / Non-Goals

**Goals:** no backend test reads or changes the story data, and a new test that tries to do so fails.

**Non-Goals:**

- The frontend tests. They run in Vitest without the server and do not touch the file system of the checkout.
- Access through `node:fs`, `Bun.write()`, named imports of `node:fs/promises`, or child processes. The replacement cannot see them. The server and the tests use the default import, and children inherit the changed environment. `AGENTS.md` names this gap.
- Calls that reach the directory without naming a path below it: recursive calls on a directory above it, `glob()`, and symbolic links. No test does this.
- A child process with an environment of its own that lacks `PLAYGROUND_DIR`. It uses the default of `config.ts`. `server_test.ts` sets the variable, and `AGENTS.md` names the rule.
- Changes to `writer/lib/config.ts` or to `template_test.ts`. The latter works unchanged in the temporary directory.

## Decisions

**Change the environment, then guard the file system.** The new value of `PLAYGROUND_DIR` keeps the existing tests working. The guard catches a test that builds the path on its own. An alternative, a check of the directory before and after the run, cannot tell a test from a server of the user that writes at the same time, and finds a deleted file too late.

**Refuse and record.** Server code often catches file errors, so a rejected promise alone could stay unnoticed. The guard remembers the refused calls and throws in `afterAll()`. The test of the guard takes its own refused calls out of the list with `takeRefusedCalls()`.

**Test the entry in `bunfig.toml`.** The test file of the guard imports the guard, so it would pass without the entry. One of its tests therefore starts a test runner in the checkout, whose test file does not import the guard. If the guard is not loaded, the call in that file fails without an effect, because the parent directory does not exist.

**Empty strings for the log paths.** `LOG_FILE=""` is the documented way to turn a log file off, and child processes inherit it. The test of the defaults in `config_coverage_test.ts` therefore expects no log file for an empty string, too, and clears `PLAYGROUND_DIR` for its own child.

## Risks / Trade-offs

- [The tests are started in another directory, where Bun does not find `bunfig.toml`] → `AGENTS.md` says to start them from the repository root. The package scripts always run there.
- [A future Bun version makes the functions of the module read-only] → The test of the guard fails, because it expects refused calls.
- [A developer sets `PROMPT_FILE` in the shell] → The guard removes it, so the default path below the temporary directory applies.

### Patch: guard

````diff
diff --git a/bunfig.toml b/bunfig.toml
index 3b47b55..af2d109 100644
--- a/bunfig.toml
+++ b/bunfig.toml
@@ -3,5 +3,7 @@
 auto = "disable"
 
 [test]
+# Keeps the tests away from the story data in playground/.
+preload = ["./tests/_support/playground-guard.ts"]
 coverageSkipTestFiles = true
 coveragePathIgnorePatterns = ["tests/**", "../**", "**/node_modules/**"]
diff --git a/tests/_support/playground-guard.ts b/tests/_support/playground-guard.ts
new file mode 100644
index 0000000..d96e029
--- /dev/null
+++ b/tests/_support/playground-guard.ts
@@ -0,0 +1,56 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+//
+// Keeps the tests away from the story data in `playground/`. `bunfig.toml` loads this module
+// before every test file, so it runs before `writer/lib/config.ts` reads the environment.
+
+import fs from "node:fs/promises";
+import { join, relative, resolve, sep } from "node:path";
+import process from "node:process";
+import { fileURLToPath } from "node:url";
+import { afterAll } from "bun:test";
+import { makeTempDirSync } from "./harness.ts";
+
+// Child processes inherit these values. An empty log path turns the log file off.
+process.env.PLAYGROUND_DIR = join(makeTempDirSync({ prefix: "test-data-" }), "playground");
+process.env.LOG_FILE = "";
+process.env.LLM_LOG_FILE = "";
+delete process.env.PROMPT_FILE;
+
+const PLAYGROUND = resolve(import.meta.dirname, "../../playground");
+/** These functions take a path as their second argument, too. */
+const TWO_PATHS: ReadonlySet<string> = new Set(["copyFile", "cp", "link", "rename", "symlink"]);
+
+const refused: string[] = [];
+
+function isInPlayground(path: unknown): boolean {
+  if (typeof path !== "string" && !(path instanceof URL)) return false;
+  const inner = relative(PLAYGROUND, resolve(path instanceof URL ? fileURLToPath(path) : path));
+  return inner !== ".." && !inner.startsWith(`..${sep}`);
+}
+
+/** Returns the calls that were refused so far, and forgets them. */
+export function takeRefusedCalls(): string[] {
+  return refused.splice(0);
+}
+
+// Tests and server import this object, so replacing its functions covers them. Neither named
+// imports nor child processes see the replacement.
+const functions = fs as unknown as Record<string, unknown>;
+for (const [name, original] of Object.entries(functions)) {
+  if (typeof original !== "function") continue;
+  functions[name] = (...args: unknown[]) => {
+    const paths = args.slice(0, TWO_PATHS.has(name) ? 2 : 1).filter(isInPlayground);
+    if (paths.length > 0) {
+      const call = `fs.${name}(${paths.join(", ")})`;
+      refused.push(call);
+      return Promise.reject(new Error(`A test must not touch the story data: ${call}`));
+    }
+    return (original as (...args: unknown[]) => unknown).apply(fs, args);
+  };
+}
+
+// The code under test may catch the error, so the file fails as well.
+afterAll(() => {
+  const calls = takeRefusedCalls();
+  if (calls.length > 0) throw new Error(`A test touched the story data: ${calls.join(", ")}`);
+});
diff --git a/tests/writer/lib/playground-guard_test.ts b/tests/writer/lib/playground-guard_test.ts
new file mode 100644
index 0000000..12d4231
--- /dev/null
+++ b/tests/writer/lib/playground-guard_test.ts
@@ -0,0 +1,64 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+//
+// The refused calls below name files that do not exist, and the guard stops them before they
+// reach the file system.
+
+import { spawnSync } from "node:child_process";
+import fs from "node:fs/promises";
+import { join, relative } from "node:path";
+import process from "node:process";
+import { fileURLToPath, pathToFileURL } from "node:url";
+import { assert, assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
+import { takeRefusedCalls } from "../../_support/playground-guard.ts";
+import { makeTempDir, test } from "../../_support/harness.ts";
+import { PLAYGROUND_DIR } from "../../../writer/lib/config.ts";
+
+const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
+const PRIVATE = join(ROOT, "playground", "no-such-directory", "file.md");
+const REFUSED = "must not touch the story data";
+
+test("the server modules use a temporary data directory in the tests", () => {
+  assert(relative(join(ROOT, "playground"), PLAYGROUND_DIR).startsWith(".."), PLAYGROUND_DIR);
+});
+
+test("file access below playground/ of the checkout is refused", async () => {
+  const source = join(await makeTempDir(), "source.md");
+  await fs.writeFile(source, "playground/file.md");
+  const calls = [
+    () => fs.writeFile(PRIVATE, "text"),
+    () => fs.readFile(pathToFileURL(PRIVATE), "utf8"),
+    () => fs.rm(relative(process.cwd(), PRIVATE)),
+    () => fs.copyFile(source, PRIVATE),
+    () => fs.rename(PRIVATE, source),
+    () => fs.writeFile(join(ROOT, "playground", "..no-such-directory", "file.md"), "text"),
+  ];
+  try {
+    for (const call of calls) await assertRejects(call, Error, REFUSED);
+  } finally {
+    assertEquals(takeRefusedCalls().length, calls.length);
+  }
+  assertEquals(await fs.readFile(source, "utf8"), "playground/file.md");
+});
+
+test("a test file fails when the code under test hides the refusal", async () => {
+  const dir = await makeTempDir();
+  const file = join(dir, "fixture_test.ts");
+  await fs.writeFile(
+    file,
+    `import fs from "node:fs/promises";
+import { test } from "bun:test";
+test("fixture", async () => {
+  await fs.mkdir(${JSON.stringify(PRIVATE)}).catch(() => {});
+});
+`,
+  );
+  // Starts in the checkout, so that `bunfig.toml` has to load the guard. Without the guard, the
+  // call fails as well, because the parent directory does not exist.
+  const { status, stdout, stderr } = spawnSync(process.execPath, ["test", "--no-env-file", file], {
+    cwd: ROOT,
+    encoding: "utf8",
+    timeout: 30_000,
+  });
+  assert(status !== 0, stdout + stderr);
+  assertStringIncludes(stdout + stderr, `touched the story data: fs.mkdir(${PRIVATE})`);
+});
````

### Patch: tests

````diff
diff --git a/scripts/__tests__/introspect-hooks_test.ts b/scripts/__tests__/introspect-hooks_test.ts
index 6ce8e1a..4565164 100644
--- a/scripts/__tests__/introspect-hooks_test.ts
+++ b/scripts/__tests__/introspect-hooks_test.ts
@@ -8,7 +8,7 @@
 import { dirname, join } from "node:path";
 import { fileURLToPath } from "node:url";
 import { assert, assertEquals } from "@std/assert";
-import { runScript, test } from "../../tests/_support/harness.ts";
+import { makeTempDir, runScript, test } from "../../tests/_support/harness.ts";
 
 const here = dirname(fileURLToPath(import.meta.url));
 const scriptPath = join(here, "..", "introspect-hooks.ts");
@@ -19,6 +19,8 @@ test({
     await t.step("exits 0 and emits valid JSON shape, no passphrase leak", async () => {
       const sentinel = "passphrase-sentinel-9f3a";
       const { code, stdout, stderr } = await runScript(scriptPath, {
+        // Away from the checkout, whose `.env` the script would load.
+        cwd: await makeTempDir(),
         env: {
           PASSPHRASE: sentinel,
           PLUGIN_DIR: "",
diff --git a/tests/writer/lib/config_coverage_test.ts b/tests/writer/lib/config_coverage_test.ts
index 2f5ce90..7bf1118 100644
--- a/tests/writer/lib/config_coverage_test.ts
+++ b/tests/writer/lib/config_coverage_test.ts
@@ -78,8 +78,8 @@ async function evalAll(env: Record<string, string>): Promise<{
       THEME_DIR: c.THEME_DIR,
       PROMPT_FILE: c.PROMPT_FILE,
       LOG_LEVEL: c.LOG_LEVEL,
-      LOG_FILE: c.LOG_FILE ?? null,
-      LLM_LOG_FILE: c.LLM_LOG_FILE ?? null,
+      LOG_FILE: c.LOG_FILE || null,
+      LLM_LOG_FILE: c.LLM_LOG_FILE || null,
       llmDefaults: c.llmDefaults,
     }));
   `;
@@ -90,7 +90,9 @@ async function evalAll(env: Record<string, string>): Promise<{
 test("config.ts – defaults when no env vars set", async () => {
   // `runConfigSubprocess` merges the parent shell env, so pin the endpoint
   // vars to "" to keep this scenario independent of the developer's shell.
+  // `playground-guard.ts` sets PLAYGROUND_DIR for the other tests.
   const { values } = await evalAll({
+    PLAYGROUND_DIR: "",
     LLM_API_URL: "",
     LLM_API_BASE_URL: "",
     LLM_API_MODE: "",
@@ -115,10 +117,7 @@ test("config.ts – defaults when no env vars set", async () => {
   assertEquals(values.THEME_DIR, "./themes/");
   assertEquals(values.LOG_LEVEL, "info");
   assertEquals(values.LOG_FILE, null);
-  assert(
-    typeof values.PLAYGROUND_DIR === "string" &&
-      (values.PLAYGROUND_DIR as string).endsWith("playground"),
-  );
+  assertEquals(values.PLAYGROUND_DIR, join(ROOT, "playground"));
   assert(
     typeof values.READER_DIR === "string" && (values.READER_DIR as string).endsWith("reader-dist"),
   );
````

### Patch: docs

````diff
diff --git a/AGENTS.md b/AGENTS.md
index 42a51bd..8e3f8de 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -146,7 +146,7 @@ plugins/                  # Built-in plugins (manifest-driven) + shared utils
   thinking/               # Fold <thinking>/<think> tags into collapsible details
   user-message/           # User message lifecycle: wrap, strip from context/display
 tests/                    # Backend tests (run by `bun test`)
-  _support/               # harness.ts (test registration with steps, temporary directories, child scripts) and ws-client.ts
+  _support/               # harness.ts (test registration with steps, temporary directories, child scripts), playground-guard.ts and ws-client.ts
   fixtures/               # Shared test fixtures (plugins, stories, themes)
   writer/
     lib/                  # Backend library tests (*_test.ts)
@@ -298,7 +298,7 @@ chore: maintenance tasks
 
 Scoped variants are used when appropriate: `feat(plugins):`, `fix(reader):`.
 
-Commit messages are written in English. Do **not** add `Co-authored-by` trailers — attribute the work in the message body if it matters.
+Commit messages are written in English. Commit with `git commit -s`, which adds the `Signed-off-by` line. Do **not** add `Co-authored-by` trailers — attribute the work in the message body if it matters.
 
 ### Before finalizing a change
 
@@ -463,6 +463,7 @@ The project uses a spec-driven development workflow managed by OpenSpec skills i
 ## Important Constraints
 
 - Do **NOT** read or modify files under `playground/` — they contain user story data
+- A backend test must not touch `playground/` either. `tests/_support/playground-guard.ts`, which `bunfig.toml` loads before every test file, moves `PLAYGROUND_DIR` to a temporary directory and fails a test file that uses the story data through the default import of `node:fs/promises`. Bun reads `bunfig.toml` only from the working directory, so start the backend tests from the repository root. The guard does not see `node:fs`, named imports, `Bun.write()`, child processes, or calls that reach `playground/` from a directory above it or through a link. In test files, use the default import of `node:fs/promises` for files. A child process has to inherit `process.env` or set `PLAYGROUND_DIR` itself, because the default is `playground/` of the checkout in every working directory. If it loads `.env` or writes to relative paths, give it a temporary directory as its working directory, too
 - Do **NOT** commit `.env` or `.certs/` — they are gitignored
 - Run tests: `bun run test` (backend + frontend), `bun run test:backend`, `bun run test:frontend`; plugin tests separately: `bun test --no-env-file --isolate ./tests/plugins`
 - The frontend **has a build step**: `bun run build:reader` — edit sources in `reader-src/`, built output goes to `reader-dist/`
````
