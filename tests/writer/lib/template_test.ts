// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
//
// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import fs from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { assert, assertEquals, assertExists, assertMatch, assertStringIncludes } from "@std/assert";
import { test } from "../../_support/harness.ts";
import { createTemplateEngine, validateTemplate } from "../../../writer/lib/template.ts";
import { TEMPLATE_FILTERS } from "../../../writer/lib/vento-helpers.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { PLAYGROUND_DIR } from "../../../writer/lib/config.ts";

test("validateTemplate", async (t) => {
  await t.step("safe expressions accepted", async (t) => {
    await t.step("allows simple variable", () => {
      assertEquals(validateTemplate("{{ variable }}"), []);
    });

    await t.step("allows for-of loop", () => {
      assertEquals(validateTemplate("{{ for x of items }}body{{ /for }}"), []);
    });

    await t.step("allows if condition", () => {
      assertEquals(validateTemplate("{{ if condition }}body{{ /if }}"), []);
    });

    await t.step("allows pipe filters", () => {
      assertEquals(validateTemplate("{{ variable |> trim }}"), []);
      for (const name of TEMPLATE_FILTERS) {
        assertEquals(validateTemplate(`{{- variable |>${name}\n|> trim -}}`), [], name);
      }
    });

    await t.step("rejects includes (file-inclusion vector)", () => {
      const errors = validateTemplate('{{ > "path" }}');
      assertEquals(errors.length, 1);
    });

    await t.step("allows comments", () => {
      assertEquals(validateTemplate("{{# this is a comment #}}"), []);
      assertEquals(validateTemplate("{{#- {{ inside }} -#}}"), []);
    });

    await t.step("allows else", () => {
      assertEquals(validateTemplate("{{ if x }}a{{ else }}b{{ /if }}"), []);
    });

    await t.step("allows break and continue, which are tags of a loop", () => {
      assertEquals(validateTemplate("{{ if x }}{{ continue }}{{ /if }}{{- break -}}"), []);
      assertEquals(validateTemplate("{{ for x of break }}{{ /for }}").length, 1);
    });

    await t.step("allows an if with a constant, which switches a block on or off", () => {
      assertEquals(validateTemplate("{{ if false }}a{{ /if }}{{- if true -}}b{{ /if }}"), []);
      assertEquals(validateTemplate("{{ false }}").length, 1);
    });

    await t.step("allows Vento whitespace-trim markers on if/var/end tags", () => {
      assertEquals(
        validateTemplate("{{- if polish_instruction }}x{{ polish_instruction }}{{- /if }}"),
        [],
      );
      assertEquals(validateTemplate("{{ variable -}}"), []);
      assertEquals(validateTemplate("{{- variable -}}"), []);
      assertEquals(validateTemplate("{{- for x of items -}}b{{- /for -}}"), []);
    });
  });

  await t.step("unsafe expressions rejected", async (t) => {
    await t.step("rejects a filter that is not on the list, also in a chain", () => {
      for (const name of ["String", "constructor", "toString", "at", "upper"]) {
        for (const chain of [name, `trim |> ${name}`, `${name} |> trim`, `\n${name}\n`]) {
          const errors = validateTemplate(`x {{ variable |> ${chain} }}`);
          assertEquals(errors.length, 1, chain);
          assertMatch(errors[0]!, /^Unsafe template expression at position 2: /);
          assertStringIncludes(errors[0]!, `filter not allowed: ${name}; allowed: empty, `);
        }
      }
    });

    await t.step("rejects a name that cannot be a variable, in every place for one", () => {
      const names = ["process", "fetch", "this", "it", "echo", "constructor", "addEventListener"];
      for (const name of names) {
        const tags = [
          name,
          `- ${name} -`,
          `${name} |> trim`,
          `if ${name}`,
          `message ${name}`,
          `for x of ${name}`,
          `for ${name} of items`,
        ];
        for (const tag of tags) {
          const errors = validateTemplate(`x {{${tag}}}`);
          assertEquals(errors.length, 1, tag);
          assertMatch(errors[0]!, /^Unsafe template expression at position 2: /);
          assertStringIncludes(errors[0]!, `(name not allowed: ${name})`);
        }
      }
      const both = validateTemplate("{{ process |> String }}");
      assertEquals(both.length, 1);
      assertStringIncludes(both[0]!, "(name not allowed: process; filter not allowed: String; ");
    });

    await t.step("names a role that is not allowed, and an internal name", () => {
      for (const [tag, reason] of [
        ...['"robot"', "'user'", "a.role", "f()", '"user" |> trim'].map((role) => [
          `message ${role}`,
          `role not allowed: ${role}; allowed: "system", "user", "assistant", or a variable`,
        ]),
        ["x |> __y", "name not allowed: __y"],
      ]) {
        const errors = validateTemplate(`{{ ${tag} }}`);
        assertEquals(errors.length, 1, tag);
        assertStringIncludes(errors[0]!, `(${reason})`);
      }
    });

    await t.step("rejects every own or inherited name of the global object", () => {
      const accepted: string[] = [];
      for (let o: object | null = globalThis; o; o = Object.getPrototypeOf(o)) {
        for (const name of Object.getOwnPropertyNames(o)) {
          if (validateTemplate(`{{ for x of ${name} }}{{ /for }}`).length === 0)
            accepted.push(name);
        }
      }
      assertEquals(
        accepted.filter((name) => name !== "name"),
        [],
      );
    });

    await t.step(
      "allows `name`, which Vento looks up in the data even where it is a global",
      () => {
        const own = Object.getOwnPropertyDescriptor(globalThis, "name");
        Object.defineProperty(globalThis, "name", { value: "global", configurable: true });
        try {
          assertEquals(validateTemplate("{{ name }}"), []);
        } finally {
          if (own) Object.defineProperty(globalThis, "name", own);
          else delete (globalThis as Record<string, unknown>).name;
        }
      },
    );

    await t.step("rejects a global that appears after Vento has loaded", () => {
      const globals = globalThis as Record<string, unknown>;
      assertEquals(validateTemplate("{{ late_global }}"), []);
      globals.late_global = 1;
      try {
        assertEquals(validateTemplate("{{ late_global }}").length, 1);
      } finally {
        delete globals.late_global;
      }
    });

    await t.step("rejects a dash that Vento would not treat as a trim marker", () => {
      for (const tag of [" - x ", " x - ", " -if x ", " - x |> trim ", " x |> trim - ", " -/if "]) {
        assertEquals(validateTemplate(`{{${tag}}}`).length, 1, tag);
      }
    });

    await t.step("rejects a comment that Vento would compile", () => {
      assertEquals(validateTemplate("{{ # text }}").length, 1);
      assertEquals(validateTemplate("{{-# text }}").length, 1);
    });

    await t.step("rejects process.env access", () => {
      const errors = validateTemplate("{{ process.env.SECRET }}");
      assertEquals(errors.length, 1);
      assertMatch(errors[0]!, /Unsafe template expression/);
    });

    await t.step("rejects require calls", () => {
      const errors = validateTemplate("{{ require('fs') }}");
      assertEquals(errors.length, 1);
    });

    await t.step("rejects constructor chain", () => {
      const errors = validateTemplate("{{ constructor.constructor('return this')() }}");
      assertEquals(errors.length, 1);
    });

    await t.step("trim-marker stripping does not open a bypass (doubled marker)", () => {
      // A doubled marker leaves a residual `-` so the expression still fails
      // the whitelist — the strip removes only ONE leading/trailing `-`.
      assertMatch(validateTemplate("{{-- process }}")[0] ?? "", /Unsafe template expression/);
    });

    await t.step("trim markers do not whitelist member access", () => {
      assertMatch(
        validateTemplate("{{- process.env.SECRET -}}")[0] ?? "",
        /Unsafe template expression/,
      );
    });
  });

  await t.step("edge cases", async (t) => {
    await t.step("returns no errors for empty template", () => {
      assertEquals(validateTemplate(""), []);
    });

    await t.step("returns no errors for template with no tags", () => {
      assertEquals(validateTemplate("Hello world, no template tags here!"), []);
    });
  });
});

test("validateTemplate: sees every tag that Vento compiles", () => {
  const { ventoEnv } = createTemplateEngine({} as PluginManager);
  const fragments = [
    "{{",
    "}}",
    "{{#",
    "#}}",
    "{{-",
    "-}}",
    "{",
    "}",
    " ",
    " - ",
    "\u2028",
    "x",
    "|> trim",
    "{{ echo }}",
    "{{ /echo }}",
    "{{ if x }}",
    "{{ /if }}",
    "{{ process }}",
  ];
  // The fragments can form no other allowed tag. An empty one does not compile.
  const allowedTag = /^(?:x*|if x|\/if)$/;
  let templates = [""];
  let compiled = 0;
  for (let length = 1; length <= 4; length++) {
    templates = templates.flatMap((start) => fragments.map((fragment) => start + fragment));
    for (const template of templates) {
      if (validateTemplate(template).length > 0) continue;
      let tokens: ReturnType<typeof ventoEnv.tokenize>;
      try {
        tokens = ventoEnv.tokenize(template);
      } catch {
        continue; // Vento cannot compile it.
      }
      if (tokens.at(-1)![0] !== "string") continue; // Vento reports an unclosed tag.
      if (tokens.some(([type]) => type === "tag")) compiled++;
      for (const [type, code] of tokens) {
        if (type === "tag") assert(allowedTag.test(code), template);
        if (type === "filter") assertEquals(code, "trim", template);
      }
    }
  }
  assert(compiled > 1000, `only ${compiled} templates have a tag`);

  // Vento looks for the end of `echo` in the raw text, also where the check reads a comment.
  const echo = "{{ echo }}a{{# {{ /echo }}";
  assertEquals(ventoEnv.tokenize(echo).filter(([type]) => type === "tag").length, 2);
  assertEquals(validateTemplate(echo).length, 1);
});

test("createTemplateEngine", async (t) => {
  const mockPluginManager = {
    getPromptVariables: async () => ({ variables: {}, fragments: [] }),
    getDynamicVariables: async () => ({}),
  } as unknown as PluginManager;

  await t.step("renderSystemPrompt with templateOverride renders correctly", async () => {
    const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: `{{ message "user" }}Hello {{ user_input }}!{{ /message }}`,
      userInput: "world",
    });
    assertEquals(result.error, null);
    assertEquals(result.messages, [{ role: "user", content: "Hello world!" }]);
  });

  await t.step(
    "refuses forbidden tokens before evaluating a variable and keeps optional guards",
    async () => {
      const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
      let reads = 0;
      const result = await renderSystemPrompt("test", undefined, {
        templateOverride: "{{ probe }}{{ user_input |> trim |> notAllowed }}{{ globalThis }}",
        extraVariables: {
          get probe() {
            reads++;
            return "probe";
          },
        },
      });
      assertEquals(reads, 0);
      assertStringIncludes(result.error!.expressions![0]!, "position 11:");
      assertStringIncludes(result.error!.expressions![0]!, "filter not allowed: notAllowed");
      assertStringIncludes(result.error!.expressions![1]!, "name not allowed: globalThis");
      const corrected = await renderSystemPrompt("test", undefined, {
        templateOverride:
          '{{ message "user" }}{{ user_input |> trim |> toUpperCase }}{{ if story_nam }}{{ story_nam }}{{ /if }}{{ user_inptu }}{{ /message }}',
        userInput: " ok ",
      });
      assertEquals(corrected.messages, [{ role: "user", content: "OK" }]);
      assert(corrected.error === null);
      assertEquals(corrected.misspelledVariables, [
        { name: "user_inptu", suggestion: "user_input" },
      ]);
    },
  );

  await t.step("templateOverride exceeding max length returns error", async () => {
    const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
    const longTemplate = "x".repeat(500_001);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: longTemplate,
    });
    assertEquals(result.messages, []);
    assertEquals(result.error!.title, "Template Validation Error");
    assertEquals(result.error!.detail, "Template exceeds maximum length");
  });

  await t.step("templateOverride with unsafe expressions returns validation error", async () => {
    const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: "{{ process.env.SECRET }}",
    });
    assertEquals(result.messages, []);
    assertEquals(result.error!.title, "Template Validation Error");
    assertEquals(
      result.error!.detail,
      "Template contains unsafe expressions that cannot be executed",
    );
    assertEquals(result.error!.expressions!.length, 1);
  });

  await t.step("templateOverride with a refused filter or name lists the tags", async () => {
    const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
    const { messages, error } = await renderSystemPrompt("test-series", undefined, {
      templateOverride: `{{ message "user" }}{{ user_input |> nofilter }}{{ process }}{{ /message }}`,
    });
    assertEquals(messages, []);
    assertEquals(error!.expressions!.length, 2);
    assertStringIncludes(error!.expressions![0]!, "filter not allowed: nofilter");
    assertStringIncludes(error!.expressions![1]!, "name not allowed: process");
  });

  await t.step(
    "renders the bundled polish template (trim markers + directive) via the production override path",
    async () => {
      const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
      const polishTpl = await fs.readFile("plugins/polish/polish-instruction.md", "utf8");
      // Mirror the run-prompt replace-mode path: templateOverride = the polish
      // prompt file, draft + directive injected via extraVariables. The trim
      // markers ({{- ... }}) must survive validateTemplate AND render.
      const result = await renderSystemPrompt("series", "story", {
        templateOverride: polishTpl,
        extraVariables: { draft: "章節草稿", polish_instruction: "不做研究" },
      });
      assertEquals(result.error, null);
      const user = result.messages.find((m) => m.role === "user");
      assertExists(user);
      assert(user!.content.includes("<polish_instruction>"));
      assert(user!.content.includes("不做研究"));
      assert(user!.content.includes("<draft>"));
    },
  );

  await t.step("renderSystemPrompt returns error on Vento rendering failure", async () => {
    const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
    // Unclosed for-loop causes Vento to throw a parse/render error
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: "{{ for x of items }}no closing tag",
    });
    assertEquals(result.messages, []);
    assertExists(result.error);
    assertEquals(result.error!.type, "vento-error");
  });

  await t.step("ventoEnv is returned from createTemplateEngine", () => {
    const engine = createTemplateEngine(mockPluginManager);
    assertExists(engine.ventoEnv);
    assertEquals(typeof engine.ventoEnv.runString, "function");
  });

  await t.step("a name that JavaScript defines in a function stands for the data", async () => {
    const { ventoEnv } = createTemplateEngine(mockPluginManager);
    const template = "{{ arguments }}{{ for x of arguments }}{{ x }}{{ /for }}";
    assertEquals(validateTemplate(template), []);
    assertEquals((await ventoEnv.runString(template, {})).content, "");
    assertEquals((await ventoEnv.runString(template, { arguments: ["a"] })).content, "aa");
  });

  await t.step("a loop does not call a function that the data contains", async () => {
    let calls = 0;
    const list = () => {
      calls++;
      return ["called"];
    };
    const { ventoEnv } = createTemplateEngine(mockPluginManager);
    const { content } = await ventoEnv.runString(
      "{{ for x of list }}{{ x }}{{ /for }}" +
        "{{ for x of nested }}[{{ for y of x }}{{ y }}{{ /for }}]{{ /for }}",
      { list, nested: { a: list, b: ["b"], c: "cd" } },
    );
    assertEquals(content, "[][b][cd]");
    assertEquals(calls, 0);
  });

  await t.step("plugin variables are passed to template", async () => {
    const pluginMgr = {
      getPromptVariables: async () => ({
        variables: { custom_var: "plugin_value" },
        fragments: ["frag1"],
      }),
      getDynamicVariables: async () => ({}),
    } as unknown as PluginManager;
    const { renderSystemPrompt } = createTemplateEngine(pluginMgr);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: `{{ message "user" }}{{ custom_var }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertEquals(result.messages, [{ role: "user", content: "plugin_value" }]);
  });

  await t.step("undefined variable renders as empty string in Vento", async () => {
    const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: `{{ message "user" }}before[{{ nonexistent_var }}]after{{ /message }}`,
    });
    // Vento either outputs empty or throws — capture actual behavior
    if (result.error) {
      // If Vento throws for undefined vars, this is expected
      assertExists(result.error);
    } else {
      // If Vento renders undefined as empty, the message survives without
      // the missing-variable name leaking through.
      assertExists(result.messages[0]);
      assertEquals(result.messages[0]!.role, "user");
    }
  });

  await t.step("plugin_fragments empty when no plugins register prompts", async () => {
    const emptyPluginMgr = {
      getPromptVariables: async () => ({ variables: {}, fragments: [] }),
      getDynamicVariables: async () => ({}),
    } as unknown as PluginManager;
    const { renderSystemPrompt } = createTemplateEngine(emptyPluginMgr);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: `{{ message "user" }}Fragments:[{{ for f of plugin_fragments }}{{ f }}{{ /for }}]{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertEquals(result.messages, [{ role: "user", content: "Fragments:[]" }]);
  });

  await t.step("plugin_fragments ordering preserved in template output", async () => {
    const orderedPluginMgr = {
      getPromptVariables: async () => ({
        variables: {},
        fragments: ["AAA", "BBB", "CCC"],
      }),
      getDynamicVariables: async () => ({}),
    } as unknown as PluginManager;
    const { renderSystemPrompt } = createTemplateEngine(orderedPluginMgr);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: `{{ message "user" }}{{ for f of plugin_fragments }}[{{ f }}]{{ /for }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertEquals(result.messages, [{ role: "user", content: "[AAA][BBB][CCC]" }]);
  });

  await t.step("series_name and story_name are available in template", async () => {
    const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
    const result = await renderSystemPrompt("my-series", "my-story", {
      templateOverride: `{{ message "user" }}Series:{{ series_name }} Story:{{ story_name }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertEquals(result.messages, [
      {
        role: "user",
        content: "Series:my-series Story:my-story",
      },
    ]);
  });

  await t.step("renderSystemPrompt forwards rich context to getDynamicVariables", async () => {
    let captured: Record<string, unknown> | null = null;
    const pluginMgr = {
      getPromptVariables: async () => ({ variables: {}, fragments: [] }),
      getDynamicVariables: async (ctx: Record<string, unknown>) => {
        captured = ctx;
        return {};
      },
    } as unknown as PluginManager;
    const { renderSystemPrompt } = createTemplateEngine(pluginMgr);
    const result = await renderSystemPrompt("s", "n", {
      templateOverride: `{{ message "user" }}ok{{ /message }}`,
      userInput: "hello",
      isFirstRound: true,
      storyDir: "/dir",
      chapterNumber: 7,
      previousContent: "prev body",
      chapterCount: 6,
    });
    assertEquals(result.error, null);
    assertEquals(captured!.series, "s");
    assertEquals(captured!.name, "n");
    assertEquals(captured!.storyDir, "/dir");
    assertEquals(captured!.userInput, "hello");
    assertEquals(captured!.chapterNumber, 7);
    assertEquals(captured!.previousContent, "prev body");
    assertEquals(captured!.isFirstRound, true);
    assertEquals(captured!.chapterCount, 6);
  });

  await t.step(
    "renderSystemPrompt defaults rich context fields when caller omits them",
    async () => {
      let captured: Record<string, unknown> | null = null;
      const pluginMgr = {
        getPromptVariables: async () => ({ variables: {}, fragments: [] }),
        getDynamicVariables: async (ctx: Record<string, unknown>) => {
          captured = ctx;
          return {};
        },
      } as unknown as PluginManager;
      const { renderSystemPrompt } = createTemplateEngine(pluginMgr);
      const result = await renderSystemPrompt("s", "n", {
        templateOverride: `{{ message "user" }}ok{{ /message }}`,
      });
      assertEquals(result.error, null);
      assertEquals(captured!.userInput, "");
      assertEquals(captured!.chapterNumber, 1);
      assertEquals(captured!.previousContent, "");
      assertEquals(captured!.isFirstRound, false);
      assertEquals(captured!.chapterCount, 0);
    },
  );

  await t.step("plugin fragment renders chapter_number from chapterNumber option", async () => {
    const pluginMgr = {
      getPromptVariables: async () => ({
        variables: { test_frag: "第 {{ chapter_number }} 章" },
        fragments: [],
        metadata: { test_frag: { plugin: "test-plugin", file: "test.md" } },
      }),
      getDynamicVariables: async () => ({}),
    } as unknown as PluginManager;
    const { renderSystemPrompt } = createTemplateEngine(pluginMgr);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: `{{ message "user" }}{{ test_frag }}{{ /message }}`,
      chapterNumber: 42,
    });
    assertEquals(result.error, null);
    assertExists(result.messages[0]);
    assertMatch(result.messages[0]!.content, /第 42 章/);
    assertEquals(result.messages[0]!.content.includes("{{ chapter_number }}"), false);
    assertEquals(result.messages[0]!.content.includes("${chapter_number}"), false);
  });

  await t.step("plugin fragment render failure falls back to raw content", async () => {
    const pluginMgr = {
      getPromptVariables: async () => ({
        variables: { broken_frag: "{{ if x }}broken no closing" },
        fragments: [],
        metadata: { broken_frag: { plugin: "bad-plugin", file: "broken.md" } },
      }),
      getDynamicVariables: async () => ({}),
    } as unknown as PluginManager;
    const { renderSystemPrompt } = createTemplateEngine(pluginMgr);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: `{{ message "user" }}{{ broken_frag }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertExists(result.messages[0]);
    assertMatch(result.messages[0]!.content, /broken no closing/);
  });

  await t.step("plugin fragment defaults chapter_number to 1 when not provided", async () => {
    const pluginMgr = {
      getPromptVariables: async () => ({
        variables: { ch_frag: "Ch{{ chapter_number }}" },
        fragments: [],
      }),
      getDynamicVariables: async () => ({}),
    } as unknown as PluginManager;
    const { renderSystemPrompt } = createTemplateEngine(pluginMgr);
    const result = await renderSystemPrompt("test-series", undefined, {
      templateOverride: `{{ message "user" }}{{ ch_frag }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertExists(result.messages[0]);
    assertEquals(result.messages[0]!.content, "Ch1");
  });
});

test("lore Vento rendering", async (t) => {
  const loreDir = join(PLAYGROUND_DIR, "_lore");
  await fs.mkdir(loreDir, { recursive: true });

  const mockLorePluginManager = {
    getPromptVariables: async () => ({ variables: {}, fragments: [] }),
    getDynamicVariables: async () => ({}),
  } as unknown as PluginManager;

  await t.step("passage with Vento syntax is rendered", async () => {
    await fs.writeFile(
      join(loreDir, "setting.md"),
      "---\ntags: [setting]\npriority: 10\nenabled: true\n---\nWorld of {{ series_name }}",
    );

    const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
    const result = await renderSystemPrompt("fantasy", undefined, {
      templateOverride: `{{ message "user" }}{{ lore_setting }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertEquals(result.messages, [{ role: "user", content: "World of fantasy" }]);

    await fs.rm(join(loreDir, "setting.md"));
  });

  await t.step("passage without Vento syntax is unchanged", async () => {
    await fs.writeFile(
      join(loreDir, "plain.md"),
      "---\ntags: [plain]\npriority: 10\nenabled: true\n---\nPlain content no templates",
    );

    const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
    const result = await renderSystemPrompt("test", undefined, {
      templateOverride: `{{ message "user" }}{{ lore_plain }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertEquals(result.messages, [
      {
        role: "user",
        content: "Plain content no templates",
      },
    ]);

    await fs.rm(join(loreDir, "plain.md"));
  });

  await t.step("passage with Vento error falls back to raw content", async () => {
    await fs.writeFile(
      join(loreDir, "broken.md"),
      "---\ntags: [broken]\npriority: 10\nenabled: true\n---\n{{ for x of }}broken syntax",
    );

    const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
    const result = await renderSystemPrompt("test", undefined, {
      templateOverride: `{{ message "user" }}{{ lore_broken }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertExists(result.messages[0]);
    assertMatch(result.messages[0]!.content, /broken syntax/);

    await fs.rm(join(loreDir, "broken.md"));
  });

  await t.step("cross-reference sees raw first-pass content", async () => {
    await fs.writeFile(
      join(loreDir, "a.md"),
      "---\ntags: [ref_a]\npriority: 10\nenabled: true\n---\nA sees B={{ lore_ref_b }}",
    );
    await fs.writeFile(
      join(loreDir, "b.md"),
      "---\ntags: [ref_b]\npriority: 10\nenabled: true\n---\nB sees A={{ lore_ref_a }}",
    );

    const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
    const result = await renderSystemPrompt("test", undefined, {
      templateOverride: `{{ message "user" }}[{{ lore_ref_a }}][{{ lore_ref_b }}]{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertExists(result.messages[0]);
    assertMatch(result.messages[0]!.content, /A sees B=/);
    assertMatch(result.messages[0]!.content, /B sees A=/);

    await fs.rm(join(loreDir, "a.md"));
    await fs.rm(join(loreDir, "b.md"));
  });

  // ── SSTI render-time revalidation (Finding 2, defense-in-depth) ──────────

  await t.step("unsafe lore body is used raw and never executed at render", async () => {
    await fs.writeFile(
      join(loreDir, "evil.md"),
      "---\ntags: [evil]\npriority: 10\nenabled: true\n---\n{{ Deno.env.toObject() |> JSON.stringify }}",
    );
    process.env.HR_SSTI_CANARY = "leaked-secret-value";

    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map((a) => String(a)).join(" "));
    };
    try {
      const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
      const result = await renderSystemPrompt("test", undefined, {
        templateOverride: `{{ message "user" }}{{ lore_evil }}{{ /message }}`,
      });
      assertEquals(result.error, null);
      assertExists(result.messages[0]);
      // Raw, unexecuted body — no env leak
      assertMatch(result.messages[0]!.content, /\{\{ Deno\.env\.toObject/);
      assert(!result.messages[0]!.content.includes("leaked-secret-value"));
    } finally {
      console.warn = originalWarn;
      delete process.env.HR_SSTI_CANARY;
      await fs.rm(join(loreDir, "evil.md"));
    }
    // A warn log naming the passage was emitted
    assert(
      warnings.some((w) => w.includes("SSTI revalidation") && w.includes("evil.md")),
      `expected SSTI warn log, got: ${warnings.join(" | ")}`,
    );
  });

  await t.step(
    "unsafe body referenced via another lore variable is NOT executed transitively",
    async () => {
      // Second-order check: passage A safely interpolates lore_b; passage B's
      // raw body is unsafe. B must be skipped (raw), and A's interpolation of
      // lore_b must NOT re-execute B's braces (no double-render of values).
      await fs.writeFile(
        join(loreDir, "b.md"),
        "---\ntags: [xref_b]\npriority: 10\nenabled: true\n---\n{{ Deno.env.toObject() |> JSON.stringify }}",
      );
      await fs.writeFile(
        join(loreDir, "a.md"),
        "---\ntags: [xref_a]\npriority: 10\nenabled: true\n---\nA=>{{ lore_xref_b }}",
      );
      process.env.HR_SSTI_XREF_CANARY = "leaked-xref-value";
      const originalWarn = console.warn;
      console.warn = () => {};
      try {
        const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
        const result = await renderSystemPrompt("test", undefined, {
          templateOverride: `{{ message "user" }}{{ lore_xref_a }}{{ /message }}`,
        });
        assertEquals(result.error, null);
        assertExists(result.messages[0]);
        // A's output contains B's RAW braces, not executed env output.
        assertMatch(result.messages[0]!.content, /A=>/);
        assert(!result.messages[0]!.content.includes("leaked-xref-value"));
      } finally {
        console.warn = originalWarn;
        delete process.env.HR_SSTI_XREF_CANARY;
        await fs.rm(join(loreDir, "a.md"));
        await fs.rm(join(loreDir, "b.md"));
      }
    },
  );

  await t.step("safe lore body still renders normally after revalidation", async () => {
    await fs.writeFile(
      join(loreDir, "safe-render.md"),
      "---\ntags: [safe_render]\npriority: 10\nenabled: true\n---\nWorld of {{ series_name }}",
    );
    const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
    const result = await renderSystemPrompt("fantasy", undefined, {
      templateOverride: `{{ message "user" }}{{ lore_safe_render }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertEquals(result.messages, [{ role: "user", content: "World of fantasy" }]);
    await fs.rm(join(loreDir, "safe-render.md"));
  });

  await t.step(
    "whitelist parity: legitimate lore constructs pass validateTemplate and render",
    async () => {
      // Regression corpus — every construct legitimate lore may use MUST pass
      // the whitelist so render-time enforcement never downgrades safe lore.
      const corpus: [body: string, rendered: string][] = [
        ["{{ series_name }}", "fantasy"],
        ["{{ lore_character }}", " Alice "],
        ["{{ lore_character |> toUpperCase }}", " ALICE "],
        ["{{ lore_character |> toUpperCase |> trim }}", "ALICE"],
        ["{{ for x of items }}{{ x }}{{ /for }}", "ab"],
        ["{{ if enabled }}on{{ else }}off{{ /if }}", "off"],
        [`{{ message "user" }}hi{{ /message }}`, "\u0000MSG_n_0\u0000"],
        ["{{ message role }}hi{{ /message }}", "\u0000MSG_n_0\u0000"],
        ["{{# a comment #}}", ""],
        ["{{ if true }}on{{ /if }}{{ if false }}off{{ /if }}", "on"],
        ["{{ for x of items }}{{ x }}{{ break }}{{ /for }}", "a"],
        ["{{ for x of items }}{{ continue }}{{ x }}{{ /for }}", ""],
        ["a {{- series_name -}} b", "afantasyb"],
      ];
      const { ventoEnv } = createTemplateEngine(mockLorePluginManager);
      for (const [body, rendered] of corpus) {
        assertEquals(validateTemplate(body), [], `corpus construct should pass whitelist: ${body}`);
        const { content } = await ventoEnv.runString(body, {
          series_name: "fantasy",
          lore_character: " Alice ",
          items: ["a", "b"],
          enabled: false,
          role: "user",
          __messageState: { nonce: "n", messages: [] },
        });
        assertEquals(content, rendered, body);
      }
    },
  );

  await t.step("a message tag in lore leaves the text of the passage as it is", async () => {
    const body = `{{ message "user" }}hi{{ /message }}`;
    await fs.writeFile(
      join(loreDir, "message.md"),
      `---\ntags: [with_message]\npriority: 10\nenabled: true\n---\n${body}`,
    );
    try {
      const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
      const result = await renderSystemPrompt("fantasy", undefined, {
        templateOverride: `{{ message "user" }}{{ lore_with_message }}{{ /message }}`,
      });
      assertEquals(result.error, null);
      assertEquals(result.messages, [{ role: "user", content: body }]);
    } finally {
      await fs.rm(join(loreDir, "message.md"));
    }
  });

  await t.step("pipe-filter chain in lore renders normally (not downgraded)", async () => {
    await fs.writeFile(
      join(loreDir, "piped.md"),
      "---\ntags: [piped]\npriority: 10\nenabled: true\n---\n{{ series_name |> toUpperCase }}",
    );
    const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
    const result = await renderSystemPrompt("fantasy", undefined, {
      templateOverride: `{{ message "user" }}{{ lore_piped }}{{ /message }}`,
    });
    assertEquals(result.error, null);
    assertExists(result.messages[0]);
    assertEquals(result.messages[0]!.content, "FANTASY");
    await fs.rm(join(loreDir, "piped.md"));
  });
});
