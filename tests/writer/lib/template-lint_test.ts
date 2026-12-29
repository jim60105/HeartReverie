// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import fs from "node:fs/promises";
import { resolve } from "node:path";
import { assert, assertEquals } from "@std/assert";
import vento from "ventojs";
import { makeTempDir, test } from "../../_support/harness.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { createTemplateEngine, validateTemplate } from "../../../writer/lib/template.ts";
import { lintTemplate, TEMPLATE_LINT_MAX_LENGTH } from "../../../writer/lib/template-lint.ts";
import { buildVariableCatalog } from "../../../writer/lib/template-lint-catalog.ts";

function mkEnv() {
  return vento();
}

async function mkPM() {
  const tmp = await makeTempDir();
  const hd = new HookDispatcher();
  const pm = new PluginManager(tmp, undefined, hd, await makeTempDir());
  await pm.init();
  return { pm, tmp };
}

test("lintTemplate: clean system template produces zero errors", async () => {
  const { pm, tmp } = await mkPM();
  try {
    const diagnostics = await lintTemplate({
      source: "Hello {{ user_input }} in {{ series_name }}",
      templatePath: "system.md",
      kind: "system",
      ventoEnv: mkEnv(),
      pluginManager: pm,
      playgroundDir: tmp,
    });
    const errors = diagnostics.filter((d) => d.severity === "error");
    assertEquals(errors.length, 0);
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("lintTemplate: rejects unsafe set/include/import via vento.unsafe-expression", async () => {
  const { pm, tmp } = await mkPM();
  try {
    const samples = ["{{ set evil = 1 }}", "{{ include 'x.vto' }}", "{{> 1 + 1 }}"];
    for (const source of samples) {
      const diagnostics = await lintTemplate({
        source,
        templatePath: "system.md",
        kind: "system",
        ventoEnv: mkEnv(),
        pluginManager: pm,
        playgroundDir: tmp,
      });
      assert(
        diagnostics.some((d) => d.ruleId === "vento.unsafe-expression"),
        `expected vento.unsafe-expression for ${source}; got ${JSON.stringify(diagnostics)}`,
      );
    }
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("lintTemplate: parse error surfaces as vento.parse-error", async () => {
  const { pm, tmp } = await mkPM();
  try {
    const diagnostics = await lintTemplate({
      source: "{{ if user_input }}\nunterminated",
      templatePath: "system.md",
      kind: "system",
      ventoEnv: mkEnv(),
      pluginManager: pm,
      playgroundDir: tmp,
    });
    assertEquals(
      diagnostics.map((d) => [d.ruleId, d.severity]),
      [["vento.parse-error", "error"]],
    );
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("lintTemplate: compiles only a source that passes the check", async () => {
  const { pm, tmp } = await mkPM();
  const ventoEnv = createTemplateEngine(pm).ventoEnv;
  const compile = ventoEnv.compile.bind(ventoEnv);
  const compiled: string[] = [];
  ventoEnv.compile = (source, ...rest) => {
    compiled.push(source);
    return compile(source, ...rest);
  };
  ventoEnv.runString = () => {
    throw new Error("the lint rendered a template");
  };
  const lint = (source: string) =>
    lintTemplate({
      source,
      templatePath: "system.md",
      kind: "system",
      ventoEnv,
      pluginManager: pm,
      playgroundDir: tmp,
    });
  const nested = `{{ message "system" }}\n{{ message "user" }}x{{ /message }}\n{{ /message }}`;
  try {
    // Every refused tag is reported, and nothing that only the compiler or the catalog finds.
    const refused = await lint(
      `${nested}\n{{ unknown_var_xyz }}{{ set x = 1 }}\n {{ user_input |> upper }}\n{{ message "robot" }}`,
    );
    assertEquals(
      refused.map(({ ruleId, severity, line, column }) => [ruleId, severity, line, column]),
      [
        ["vento.unsafe-expression", "error", 4, 22],
        ["vento.unsafe-expression", "error", 5, 2],
        ["vento.unsafe-expression", "error", 6, 1],
      ],
    );
    assertEquals(compiled, []);

    const accepted = await lint(`{{ unknown_var_xyz }}`);
    assertEquals(
      accepted.map(({ ruleId }) => ruleId),
      ["vento.unknown-variable"],
    );
    const found = await lint(nested);
    assertEquals(
      found.map(({ ruleId, line, column }) => [ruleId, line, column]),
      [["vento.message-nested", 2, 1]],
    );
    const roleless = await lint("a\n{{ message }}x{{ /message }}");
    assertEquals(
      roleless.map(({ ruleId, line }) => [ruleId, line]),
      [["vento.message-invalid-role", 2]],
    );
    assertEquals(compiled.length, 3);
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("lintTemplate: gives the hint only when the error states no reason", async () => {
  const { pm, tmp } = await mkPM();
  try {
    for (const [source, hint] of [
      ["{{ include './x.md' }}", true],
      ["{{> 1 + 1 }}", true],
      ["{{ set x = 1 }}", true],
      ["{{ user.name }}", true],
      ["{{ user_input |> upper }}", false],
      ["{{ process }}", false],
      ["{{ __messageState }}", false],
      ['{{ message "robot" }}', false],
    ] as const) {
      const [diagnostic] = await lintTemplate({
        source,
        templatePath: "system.md",
        kind: "system",
        ventoEnv: mkEnv(),
        pluginManager: pm,
        playgroundDir: tmp,
      });
      assertEquals(diagnostic!.message.includes("getDynamicVariables()"), hint, source);
      assertEquals(diagnostic!.message.includes("not allowed: "), !hint, source);
    }
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("lintTemplate: unknown variable produces warning, not error", async () => {
  const { pm, tmp } = await mkPM();
  try {
    const diagnostics = await lintTemplate({
      source: "Hello {{ unknown_var_xyz }}",
      templatePath: "system.md",
      kind: "system",
      ventoEnv: mkEnv(),
      pluginManager: pm,
      playgroundDir: tmp,
    });
    const warn = diagnostics.find((d) => d.ruleId === "vento.unknown-variable");
    assert(warn, "expected unknown-variable warning");
    assertEquals(warn!.severity, "warning");
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("lintTemplate: refuses templates over max length", async () => {
  const { pm, tmp } = await mkPM();
  try {
    const big = "x".repeat(TEMPLATE_LINT_MAX_LENGTH + 1);
    const diagnostics = await lintTemplate({
      source: big,
      templatePath: "system.md",
      kind: "system",
      ventoEnv: mkEnv(),
      pluginManager: pm,
      playgroundDir: tmp,
    });
    assertEquals(diagnostics.length, 1);
    assertEquals(diagnostics[0]!.ruleId, "vento.long-template");
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("lintTemplate: knows the allowed filters and names a refused filter or name", async () => {
  const { pm, tmp } = await mkPM();
  const lint = (source: string) =>
    lintTemplate({
      source,
      templatePath: "system.md",
      kind: "system",
      ventoEnv: mkEnv(),
      pluginManager: pm,
      playgroundDir: tmp,
    });
  try {
    assertEquals(await lint("{{ user_input |> trim |> toUpperCase }}"), []);

    for (const [tag, reason] of [
      ["user_input |> upper", "filter not allowed: upper"],
      ["for x of process", "name not allowed: process"],
    ]) {
      const refused = (await lint(`a\n{{ ${tag} }}`)).filter(
        (d) => d.ruleId === "vento.unsafe-expression",
      );
      assertEquals(refused.length, 1);
      assertEquals([refused[0]!.line, refused[0]!.column], [2, 1]);
      assert(refused[0]!.message.includes(reason!));
    }
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("validateTemplate: accepts the default prompt and every variable that the server offers", async () => {
  const tmp = await makeTempDir();
  const pm = new PluginManager(resolve("plugins"), undefined, new HookDispatcher(), tmp);
  await pm.init();
  try {
    assertEquals(validateTemplate(await fs.readFile("system.md", "utf8")), []);
    for (const kind of ["system", "plugin-fragment", "lore"] as const) {
      const { variables } = await buildVariableCatalog({
        kind,
        pluginManager: pm,
        playgroundDir: tmp,
        series: "series",
        story: "story",
      });
      assertEquals(
        variables.some((v) => v.source.startsWith("plugin-")),
        kind !== "lore",
      );
      for (const { name, source } of variables) {
        if (source !== "vento-helper") assertEquals(validateTemplate(`{{ ${name} }}`), [], name);
      }
    }
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});
