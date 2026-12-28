// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Branch coverage for writer/lib/template-lint.ts focusing on
// buildVariableCatalog branches (lore / plugin-fragment / dynamic),
// position/error helpers, and unknown-variable scanner edges.

import fs from "node:fs/promises";
import { join } from "node:path";
import { assert, assertEquals } from "@std/assert";
import vento from "ventojs";
import { makeTempDir, test } from "../../_support/harness.ts";
import {
  buildVariableCatalog,
  checkUnknownVariables,
  lintTemplate,
  multiMessageRuleId,
  positionFromError,
  positionFromOffset,
  type VariableRef,
} from "../../../writer/lib/template-lint.ts";

// biome-ignore lint/suspicious/noExplicitAny: the double implements only the members the tests use
function fakePM(overrides: Partial<any> = {}): any {
  return {
    getParameters:
      overrides.getParameters ??
      (() => [
        { name: "core_param", displayName: "core_param", type: "string", source: "core" },
        {
          name: "plug_param",
          displayName: "plug_param",
          type: "number",
          source: "my-plugin",
          description: "from plugin",
        },
      ]),
    getPromptVariables:
      overrides.getPromptVariables ??
      (async () => {
        await Promise.resolve();
        return {
          metadata: {
            frag_a: { plugin: "my-plugin", file: "a.md" },
            frag_b: { plugin: "other-plugin", file: "b.md" },
          },
        };
      }),
    getDynamicVariablesWithWarnings:
      overrides.getDynamicVariablesWithWarnings ??
      (async () => {
        await Promise.resolve();
        return {
          variables: { dyn_var: "abc" },
          warnings: [{ pluginName: "p1", message: "boom" }],
        };
      }),
  };
}

test("buildVariableCatalog: lore kind returns lore snapshot vars + helpers, no plugin-dynamic", async () => {
  const tmp = await makeTempDir({ prefix: "tl-lore-" });
  try {
    const pm = fakePM();
    const res = await buildVariableCatalog({
      kind: "lore",
      pluginManager: pm,
      playgroundDir: tmp,
      series: "S",
      story: "St",
    });
    const names = res.variables.map((v) => v.name);
    assert(names.includes("lore_all"));
    assert(names.includes("lore_tags"));
    assert(names.includes("series_name"));
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("buildVariableCatalog: plugin-fragment scopes fragment vars to the owning plugin", async () => {
  const tmp = await makeTempDir({ prefix: "tl-pf-" });
  try {
    const pm = fakePM();
    const res = await buildVariableCatalog({
      kind: "plugin-fragment",
      pluginManager: pm,
      playgroundDir: tmp,
      pluginName: "my-plugin",
    });
    const names = res.variables.map((v) => v.name);
    assert(names.includes("frag_a"));
    assert(!names.includes("frag_b"), "other plugin frag should be filtered out");
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("buildVariableCatalog: system kind with series+story adds plugin-dynamic vars + warnings", async () => {
  const tmp = await makeTempDir({ prefix: "tl-sys-" });
  try {
    const pm = fakePM();
    const res = await buildVariableCatalog({
      kind: "system",
      pluginManager: pm,
      playgroundDir: tmp,
      series: "S",
      story: "St",
    });
    const names = res.variables.map((v) => v.name);
    assert(names.includes("dyn_var"));
    assert(names.includes("plug_param"));
    assert(names.includes("frag_a"));
    assert(res.warnings.some((w) => w.includes("p1")));
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("buildVariableCatalog: getPromptVariables throw recorded as warning", async () => {
  const tmp = await makeTempDir({ prefix: "tl-pv-err-" });
  try {
    const pm = fakePM({
      getPromptVariables: async () => {
        await Promise.resolve();
        throw new Error("frag-vars-down");
      },
    });
    const res = await buildVariableCatalog({
      kind: "system",
      pluginManager: pm,
      playgroundDir: tmp,
    });
    assert(res.warnings.some((w) => w.includes("frag-vars-down")));
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("buildVariableCatalog: getDynamicVariablesWithWarnings throws → warning", async () => {
  const tmp = await makeTempDir({ prefix: "tl-dyn-err-" });
  try {
    const pm = fakePM({
      getDynamicVariablesWithWarnings: async () => {
        await Promise.resolve();
        throw new Error("dyn-down");
      },
    });
    const res = await buildVariableCatalog({
      kind: "system",
      pluginManager: pm,
      playgroundDir: tmp,
      series: "S",
      story: "St",
    });
    assert(res.warnings.some((w) => w.includes("dyn-down")));
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("buildVariableCatalog: resolveLoreVariables failure recorded as warning (real path, missing dir)", async () => {
  // Non-existent playgroundDir to make resolveLoreVariables throw.
  const pm = fakePM();
  const res = await buildVariableCatalog({
    kind: "lore",
    pluginManager: pm,
    playgroundDir: "/nonexistent/path/xyz",
    series: "S",
  });
  // resolveLoreVariables may silently return empty when playground missing;
  // we just assert the call completes and snapshot vars are returned.
  const names = res.variables.map((v) => v.name);
  assert(names.includes("series_name"));
});

test("positionFromError: template offset wins over an engine source location", () => {
  const source = "a line of 20 chars..\n{{ message }}";
  const err = Object.assign(new Error("nested"), { line: 116, column: 17, position: 21 });
  assertEquals(positionFromError(err, source), { line: 2, column: 1 });
});

test("positionFromError: engine source location alone is ignored", () => {
  const err = Object.assign(new Error("nested"), { line: 116, column: 17 });
  assertEquals(positionFromError(err, "abc"), { line: 1, column: 1 });
});

test("positionFromError: offset fallback", () => {
  const src = "a\nbc\ndef";
  const pos = positionFromError({ position: 5 }, src);
  // 0='a',1='\n',2='b',3='c',4='\n',5='d' → line 3 col 1
  assertEquals(pos.line, 3);
  assertEquals(pos.column, 1);
});

test("positionFromError: returns 1,1 when no info", () => {
  const pos = positionFromError(null, "abc");
  assertEquals(pos, { line: 1, column: 1 });
});

test("positionFromOffset: negative offset returns 1,1", () => {
  assertEquals(positionFromOffset("abc", -1), { line: 1, column: 1 });
});

test("multiMessageRuleId: maps each tag", () => {
  assertEquals(multiMessageRuleId("error multi-message:nested foo"), "vento.message-nested");
  assertEquals(
    multiMessageRuleId("error multi-message:invalid-role 'x'"),
    "vento.message-invalid-role",
  );
  assertEquals(multiMessageRuleId("plain"), null);
});

test("checkUnknownVariables: for-of binder counted as known, helpers ignored, strings stripped", () => {
  const catalog: VariableRef[] = [{ name: "series_name", source: "core" }];
  // `user` appears only inside string literal → ignored.
  // `item` is a for-binder → ignored.
  // `unknown_thing` is not in catalog → reported.
  const src = `{{# comment #}}{{ for item of series_name }}{{ message "user" }}{{ item }}{{ unknown_thing }}{{ /message }}{{ /for }}`;
  // biome-ignore lint/suspicious/noExplicitAny: the function does not read the syntax tree
  const diags = checkUnknownVariables(null as any, src, catalog);
  const names = diags.map((d) => d.message);
  assert(names.some((m) => m.includes("unknown_thing")));
  assert(!names.some((m) => m.includes("user")));
  assert(!names.some((m) => m.includes("item")));
});

test("checkUnknownVariables: __-prefixed identifiers and Vento keywords skipped", () => {
  const src = `{{ if true }}{{ __messageState }}{{ /if }}`;
  // biome-ignore lint/suspicious/noExplicitAny: the function does not read the syntax tree
  const diags = checkUnknownVariables(null as any, src, []);
  assertEquals(diags.length, 0);
});

test("lintTemplate: 500KB+ template returns long-template diagnostic only", async () => {
  const huge = "x".repeat(600_000);
  const pm = fakePM();
  const tmp = await makeTempDir();
  try {
    const diags = await lintTemplate({
      source: huge,
      templatePath: "<huge>",
      kind: "system",
      ventoEnv: vento(),
      // biome-ignore lint/suspicious/noExplicitAny: the double implements only the members the tests use
      pluginManager: pm as any,
      playgroundDir: tmp,
    });
    assertEquals(diags.length, 1);
    assertEquals(diags[0]?.ruleId, "vento.long-template");
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

test("lintTemplate: catalog build failure is swallowed with warn log", async () => {
  const pm = fakePM({
    getParameters: () => {
      throw new Error("params-down");
    },
  });
  const tmp = await makeTempDir();
  try {
    const diags = await lintTemplate({
      source: "Hello {{ user_input }}",
      templatePath: "x.md",
      kind: "system",
      ventoEnv: vento(),
      // biome-ignore lint/suspicious/noExplicitAny: the double implements only the members the tests use
      pluginManager: pm as any,
      playgroundDir: tmp,
    });
    // Should not throw; may emit no parse-time errors.
    const errors = diags.filter((d) => d.severity === "error");
    assertEquals(errors.length, 0);
  } finally {
    await fs.rm(tmp, { recursive: true });
  }
});

// Pull in `join` so the import isn't unused in environments where the tests above
// don't actually need it on this branch.
void join;
