// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Integration tests for /api/templates endpoints (GET, POST lint, POST
// preview, PUT save). Covers auth, listing shape, lint rules, preview
// modes, PUT 403/422/400 paths, .bak rotation, and symlink rejection.

import fs from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { assert, assertEquals } from "@std/assert";
import { makeTempDir, test } from "../../_support/harness.ts";
import { createApp } from "../../../writer/app.ts";
import { createSafePath, verifyPassphrase } from "../../../writer/lib/middleware.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { createTemplateEngine } from "../../../writer/lib/template.ts";
import type { Hono } from "@hono/hono";
import type {
  AppConfig,
  AppDeps,
  BuildContinuePromptFn,
  BuildPromptResult,
} from "../../../writer/types.ts";

async function makeRequest(
  app: Hono,
  method: string,
  urlPath: string,
  body?: Record<string, unknown> | null,
  headers?: Record<string, string>,
) {
  const init: RequestInit = {
    method,
    headers: { "x-passphrase": "test-pass", ...headers },
  };
  if (body !== undefined && body !== null) {
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await app.fetch(new Request(`http://localhost${urlPath}`, init));
  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    /* not JSON */
  }
  return {
    status: res.status,
    body: parsed as Record<string, unknown>,
    headers: Object.fromEntries(res.headers),
  };
}

async function buildApp(promptName = "system.md") {
  const tmpDir = await makeTempDir({ prefix: "tpl-route-test-" });
  const pluginsDir = await makeTempDir();
  process.env.PASSPHRASE = "test-pass";
  const safePath = createSafePath(tmpDir);
  const promptFile = join(tmpDir, "_prompts", promptName);
  await fs.mkdir(join(tmpDir, "_prompts"), { recursive: true });
  await fs.writeFile(promptFile, "You are a writer.");

  const hd = new HookDispatcher();
  const pm = new PluginManager(pluginsDir, undefined, hd, await makeTempDir());
  await pm.init();
  const templateEngine = createTemplateEngine(pm);

  const config = {
    READER_DIR: "/nonexistent-reader",
    PLAYGROUND_DIR: tmpDir,
    ROOT_DIR: tmpDir,
    PROMPT_FILE: promptFile,
  } as unknown as AppConfig;

  const app = createApp({
    config,
    safePath,
    pluginManager: pm,
    hookDispatcher: hd,
    buildPromptFromStory: async () =>
      ({
        messages: [{ role: "user" as const, content: "x" }],
        previousContext: [],
        isFirstRound: true,
        ventoError: null,
        chapterFiles: [],
        chapters: [],
      }) as BuildPromptResult,
    buildContinuePromptFromStory: (async () => ({
      messages: [],
      ventoError: null,
      targetChapterNumber: 0,
      existingContent: "",
      userMessageText: "",
      assistantPrefill: "",
    })) as unknown as BuildContinuePromptFn,
    templateEngine,
    verifyPassphrase,
  } as AppDeps);

  return { app, tmpDir, pluginsDir, promptFile };
}

test({
  name: "templates routes",
  fn: async (t) => {
    const { app, tmpDir, promptFile } = await buildApp();
    try {
      await t.step("401 without passphrase", async () => {
        const res = await app.fetch(new Request("http://localhost/api/templates"));
        assertEquals(res.status, 401);
      });

      await t.step("GET /api/templates lists system.md", async () => {
        const res = await makeRequest(app, "GET", "/api/templates");
        assertEquals(res.status, 200);
        const entries = res.body.entries as Array<Record<string, unknown>>;
        assert(entries.some((e) => e.templatePath === "system.md"));
      });

      await t.step("GET /api/templates/variables returns catalog", async () => {
        const res = await makeRequest(app, "GET", "/api/templates/variables");
        assertEquals(res.status, 200);
        const vars = res.body.variables as Array<{ name: string }>;
        assert(vars.some((v) => v.name === "user_input"));
      });

      await t.step("POST /api/templates/lint surfaces SSTI", async () => {
        const res = await makeRequest(app, "POST", "/api/templates/lint", {
          templatePath: "system.md",
          source: "{{ set evil = 1 }}",
        });
        assertEquals(res.status, 200);
        const diagnostics = res.body.diagnostics as Array<{ ruleId: string }>;
        assert(diagnostics.some((d) => d.ruleId === "vento.unsafe-expression"));
      });

      await t.step(
        "lint, save and fixture preview identify refused tokens at their source location",
        async () => {
          const original = await fs.readFile(promptFile, "utf8");
          for (const token of ["user_input |> trim |> badFilter", "process", "__messageState"]) {
            const body = { templatePath: "system.md", source: "abc\n  {{ " + token + " }}" };
            const lint = await makeRequest(app, "POST", "/api/templates/lint", body);
            const [error] = lint.body.diagnostics as {
              line: number;
              column: number;
              message: string;
            }[];
            assertEquals([error?.line, error?.column], [2, 3]);
            assert(error?.message.includes(token));
            const save = await makeRequest(app, "PUT", "/api/templates", body);
            assertEquals(save.status, 422);
            const preview = await makeRequest(app, "POST", "/api/templates/preview", body);
            assertEquals(preview.status, 200);
            for (const message of [
              (save.body.expressions as string[])[0],
              (preview.body.ventoError as { message: string }).message,
            ]) {
              assert(message?.includes(token) && message.includes("position 6"));
            }
          }
          assertEquals(await fs.readFile(promptFile, "utf8"), original);
          const preview = await makeRequest(app, "POST", "/api/templates/preview", {
            templatePath: "system.md",
            source:
              '{{ message "user" }}ok{{ user_inptu }}{{ if story_nam }}{{ story_nam }}{{ /if }}{{ /message }}',
          });
          assertEquals(preview.body.messages, [{ role: "user", content: "ok" }]);
          assertEquals(preview.body.misspelledVariables, [
            { name: "user_inptu", suggestion: "user_input" },
          ]);
        },
      );

      await t.step("POST /api/templates/preview default fixture", async () => {
        const res = await makeRequest(app, "POST", "/api/templates/preview", {
          templatePath: "system.md",
          source: `{{ message "user" }}{{ user_input }}{{ /message }}`,
        });
        assertEquals(res.status, 200);
        assertEquals(res.body.kind, "messages");
      });

      await t.step("GET /api/templates/source returns existing system.md content", async () => {
        // Read existing seeded system.md content without mutating it.
        const res = await makeRequest(app, "GET", "/api/templates/source?templatePath=system.md");
        assertEquals(res.status, 200);
        assertEquals(typeof res.body.source, "string");
        assertEquals(res.body.templatePath, "system.md");
      });

      await t.step("GET /api/templates/source returns empty source for missing file", async () => {
        const res = await makeRequest(
          app,
          "GET",
          "/api/templates/source?templatePath=lore:global:does-not-exist.md",
        );
        assertEquals(res.status, 200);
        assertEquals(res.body.source, "");
      });

      await t.step("GET /api/templates/source rejects path traversal", async () => {
        const res = await makeRequest(
          app,
          "GET",
          "/api/templates/source?templatePath=lore:global:../../etc/passwd",
        );
        assertEquals(res.status, 400);
      });

      await t.step("POST /api/templates/lint does NOT flag string-literal contents", async () => {
        const res = await makeRequest(app, "POST", "/api/templates/lint", {
          templatePath: "system.md",
          source: `{{ message "user" }}{{ user_input }}{{ /message }}`,
        });
        assertEquals(res.status, 200);
        const diagnostics = res.body.diagnostics as Array<{ ruleId: string; message: string }>;
        // "user" inside the message tag's string literal must not produce an unknown-variable warning
        assert(
          !diagnostics.some(
            (d) => d.ruleId === "vento.unknown-variable" && d.message.includes("user"),
          ),
        );
      });

      await t.step("PUT plugin: → 403", async () => {
        const res = await makeRequest(app, "PUT", "/api/templates", {
          templatePath: "plugin:any:frag.md",
          source: "hi",
        });
        assertEquals(res.status, 403);
      });

      await t.step("PUT SSTI → 422", async () => {
        const res = await makeRequest(app, "PUT", "/api/templates", {
          templatePath: "system.md",
          source: "{{ set evil = 1 }}",
        });
        assertEquals(res.status, 422);
        assert(Array.isArray(res.body.expressions));
      });

      await t.step("PUT system.md success + .bak rotation", async () => {
        const res = await makeRequest(app, "PUT", "/api/templates", {
          templatePath: "system.md",
          source: "Revision A",
        });
        assertEquals(res.status, 200);
        assertEquals(await fs.readFile(promptFile, "utf8"), "Revision A");
        assertEquals(await fs.readFile(promptFile + ".bak", "utf8"), "You are a writer.");

        const res2 = await makeRequest(app, "PUT", "/api/templates", {
          templatePath: "system.md",
          source: "Revision B",
        });
        assertEquals(res2.status, 200);
        assertEquals(await fs.readFile(promptFile, "utf8"), "Revision B");
        // .bak should now hold Revision A, with a timestamped older backup beside it
        assertEquals(await fs.readFile(promptFile + ".bak", "utf8"), "Revision A");
      });

      await t.step("PUT lore with .. → 400", async () => {
        const res = await makeRequest(app, "PUT", "/api/templates", {
          templatePath: "lore:global:../escape.md",
          source: "x",
        });
        assertEquals(res.status, 400);
      });

      await t.step("lore saves cannot initialize private resend storage", async () => {
        const before = await fs.readdir(tmpDir);
        for (const templatePath of [
          "lore:series:.hr-resend-v1:foo.md",
          "lore:story:.hr-resend-v1:book:foo.md",
          "lore:story:series:.hr-resend-v1:foo.md",
        ]) {
          const res = await makeRequest(app, "PUT", "/api/templates", {
            templatePath,
            source: "not a transaction",
          });
          assertEquals(res.status, 400);
        }
        assertEquals(await fs.readdir(tmpDir), before);
      });

      await t.step("a passage alias cannot expose or overwrite private recovery data", async () => {
        const store = join(tmpDir, ".hr-resend-v1");
        const lore = join(tmpDir, "_lore");
        await fs.mkdir(store, { mode: 0o700 });
        await fs.mkdir(lore, { recursive: true });
        const target = join(store, "identity");
        await fs.writeFile(target, "synthetic", { mode: 0o600 });
        await fs.symlink(target, join(lore, "alias.md"));
        await fs.symlink(store, join(lore, "nested"));
        const url = "/api/lore/global/alias.md";
        assertEquals((await makeRequest(app, "GET", url)).status, 400);
        assertEquals(
          (
            await makeRequest(app, "PUT", url, {
              content: "overwrite",
              frontmatter: { tags: [], priority: 0, enabled: true },
            })
          ).status,
          400,
        );
        assertEquals(
          (await makeRequest(app, "GET", "/api/templates/source?templatePath=lore:global:alias.md"))
            .status,
          400,
        );
        assertEquals(
          (
            await makeRequest(app, "PUT", "/api/templates", {
              templatePath: "lore:global:nested/other.md",
              source: "overwrite",
            })
          ).status,
          400,
        );
        assertEquals(await fs.readFile(target, "utf8"), "synthetic");
        assertEquals(await fs.readdir(store), ["identity"]);
      });

      await t.step("PUT lore with invalid series segment → 400", async () => {
        const res = await makeRequest(app, "PUT", "/api/templates", {
          templatePath: "lore:series:bad..series:foo.md",
          source: "x",
        });
        assertEquals(res.status, 400);
      });

      await t.step("PUT symlink target → 400", async () => {
        const realFile = join(tmpDir, "_prompts", "real.md");
        const link = join(tmpDir, "_prompts", "link.md");
        await fs.writeFile(realFile, "original");
        try {
          await fs.rm(link);
        } catch {
          /* noop */
        }
        await fs.symlink(realFile, link);
        // The system.md path is fixed by config; instead, try to write a lore entry that we'll symlink.
        const loreDir = join(tmpDir, "_lore");
        await fs.mkdir(loreDir, { recursive: true });
        const realLore = join(loreDir, "real.md");
        const linkLore = join(loreDir, "link.md");
        await fs.writeFile(realLore, "orig");
        try {
          await fs.rm(linkLore);
        } catch {
          /* noop */
        }
        await fs.symlink(realLore, linkLore);

        const res = await makeRequest(app, "PUT", "/api/templates", {
          templatePath: "lore:global:link.md",
          source: "new",
        });
        assertEquals(res.status, 400);
      });

      await t.step("a directory is no template", async () => {
        const dir = join(tmpDir, "_lore", "folder.md");
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(`${dir}.bak`, "earlier version");
        const before = (await fs.readdir(join(tmpDir, "_lore"))).sort();
        const templatePath = "lore:global:folder.md";

        const read = await makeRequest(
          app,
          "GET",
          `/api/templates/source?templatePath=${templatePath}`,
        );
        assertEquals(read.status, 404);
        assertEquals(read.body.status, 404);
        const saved = await makeRequest(app, "PUT", "/api/templates", {
          templatePath,
          source: "x",
        });
        assertEquals(saved.status, 409);
        assertEquals(saved.body.detail, "A directory with this name exists");

        assertEquals((await fs.readdir(join(tmpDir, "_lore"))).sort(), before);
        assertEquals(await fs.readdir(dir), []);
        assertEquals(await fs.readFile(`${dir}.bak`, "utf8"), "earlier version");
      });

      await t.step("a refused save creates no directory for a name with a backslash", async () => {
        await fs.mkdir(join(tmpDir, "_lore", "a\\folder.md"), { recursive: true });
        const before = (await fs.readdir(join(tmpDir, "_lore"))).sort();
        const saved = await makeRequest(app, "PUT", "/api/templates", {
          templatePath: "lore:global:a\\folder.md",
          source: "x",
        });
        assertEquals(saved.status, 409);
        assertEquals((await fs.readdir(join(tmpDir, "_lore"))).sort(), before);
      });

      await t.step("GET /api/templates/variables honors kind=lore", async () => {
        const res = await makeRequest(app, "GET", "/api/templates/variables?kind=lore");
        assertEquals(res.status, 200);
        const vars = res.body.variables as Array<{ name: string }>;
        // lore catalog excludes engine runtime vars like user_input
        assert(!vars.some((v) => v.name === "user_input"));
      });

      await t.step("GET /api/templates/variables rejects invalid kind", async () => {
        const res = await makeRequest(app, "GET", "/api/templates/variables?kind=bogus");
        assertEquals(res.status, 400);
      });

      await t.step("POST /api/templates/lint source-form prompt-message-body", async () => {
        // body lints clean
        const ok = await makeRequest(app, "POST", "/api/templates/lint", {
          kind: "prompt-message-body",
          role: "user",
          source: "{{ user_input }}",
        });
        assertEquals(ok.status, 200);
        assertEquals((ok.body.diagnostics as unknown[]).length, 0);

        // nested message produces vento.message-nested inside the submitted source
        const nested = await makeRequest(app, "POST", "/api/templates/lint", {
          kind: "prompt-message-body",
          role: "user",
          source: `intro\n{{ message "user" }}hi{{ /message }}`,
        });
        assertEquals(nested.status, 200);
        const ndiags = nested.body.diagnostics as Array<{ ruleId: string; line: number }>;
        // The line counts within the user's source, not the synthetic wrapper.
        assertEquals(
          ndiags.filter((d) => d.ruleId === "vento.message-nested").map((d) => d.line),
          [2],
        );

        // A refused tag is reported at its place in the submitted source. Nothing is compiled, so
        // the nested message is reported once the source passes the check.
        const refused = await makeRequest(app, "POST", "/api/templates/lint", {
          kind: "prompt-message-body",
          role: "user",
          source: `{{ message "user" }}hi{{ /message }}\n  {{ set x = 1 }}`,
        });
        assertEquals(refused.status, 200);
        const rdiags = refused.body.diagnostics as Array<Record<string, unknown>>;
        assertEquals(
          rdiags.map((d) => [d.ruleId, d.line, d.column]),
          [["vento.unsafe-expression", 2, 3]],
        );
      });

      await t.step(
        "POST /api/templates/lint source-form prompt-message-body missing role",
        async () => {
          const res = await makeRequest(app, "POST", "/api/templates/lint", {
            kind: "prompt-message-body",
            source: "hi",
          });
          assertEquals(res.status, 400);
        },
      );

      await t.step("POST /api/templates/lint source-form kind=lore", async () => {
        const res = await makeRequest(app, "POST", "/api/templates/lint", {
          kind: "lore",
          source: "{{ user_input }}",
        });
        assertEquals(res.status, 200);
        // user_input is NOT in lore catalog → unknown-variable warning expected
        const diags = res.body.diagnostics as Array<{ ruleId: string }>;
        assert(diags.some((d) => d.ruleId === "vento.unknown-variable"));
      });
    } finally {
      await fs.rm(tmpDir, { recursive: true });
    }
  },
});

test("the system editor distinguishes missing files from a failed default read", async () => {
  const { app, promptFile, tmpDir, pluginsDir } = await buildApp();
  try {
    const url = "/api/templates/source?templatePath=system.md";
    await fs.rm(promptFile);
    assertEquals((await makeRequest(app, "GET", url)).body.source, "");
    await fs.mkdir(join(tmpDir, "system.md"));
    assertEquals((await makeRequest(app, "GET", url)).status, 404);
  } finally {
    await fs.rm(tmpDir, { recursive: true });
    await fs.rm(pluginsDir, { recursive: true });
  }
});

test("PUT /api/templates saves a PROMPT_FILE whose name has a backslash", async () => {
  const { app, tmpDir, promptFile } = await buildApp("a\\b.md");
  try {
    const res = await makeRequest(app, "PUT", "/api/templates", {
      templatePath: "system.md",
      source: "Revision A",
    });
    assertEquals(res.status, 200);
    assertEquals(await fs.readFile(promptFile, "utf8"), "Revision A");
    assertEquals((await fs.readdir(join(tmpDir, "_prompts"))).sort(), ["a\\b.md", "a\\b.md.bak"]);
  } finally {
    await fs.rm(tmpDir, { recursive: true });
  }
});
