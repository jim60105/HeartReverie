# Design

## Context

- `validateTemplate()` in `writer/lib/template.ts` is the only check. It runs when a template or a lore passage is saved, for a template override, for a custom prompt file and for each lore passage before rendering, for plugin fragments while the plugins load, in the preview and in the lint.
- Vento 2.3.1 resolves the name after `|>` in `ventoEnv.filters` first and has fallbacks for other names. The five string methods of this change use such a fallback.
- Vento collects the names in the compiled template and binds them with `var { … } = it`, except those in `ventojs/core/reserved.js` and those that start with `__`. This set contains the reserved words of JavaScript and the own property names of `globalThis` at the time when the module loads, without `name`. A name in it therefore never stands for the data. A name of `Object.prototype` is bound, but through the prototype of `it`.
- `toIterator()` in `ventojs/plugins/for.js` calls the operand of a loop when it is a function, and iterates over `Object.values()` of an object.
- `VENTO_HELPERS` in `writer/lib/vento-helpers.ts` lists the filters that Vento registers itself. The reader has a copy in `reader-src/src/lib/template.ts`, and `scripts/check-vento-helpers.ts` compares both with the engine.
- Vento treats `-` as a trim marker only directly beside the braces. It compiles `{{ - x }}` to the expression `- x`.
- The tokenizer reads the text after `{{ echo }}` in another way than the rest of a template, and prints it without compiling it.
- The built-in `system.md` is read from the disk and not checked. It contains no filter and passes the check.

## Goals / Non-Goals

**Goals:**

- The check accepts exactly the filters of one list, and every place that offers filters uses this list.
- No name that the check accepts refers to anything outside the template data, and a loop calls no function.

**Non-Goals:**

- Filters with arguments. The check has never accepted parentheses.
- Registering own filters on `ventoEnv`.
- Checking the built-in `system.md` at runtime.
- Checking the values that a plugin returns from `getDynamicVariables()`, apart from the loops. A plugin is code that the operator installs.

## Decisions

**Allow a string method only when it takes no argument, returns a string and leaves the value unchanged.** The five methods meet this rule and cover what a prompt needs. `trim` was named in the documentation before. Methods of arrays, constructors, conversion functions and `toString` do not meet the rule, or add nothing.

**Keep `VENTO_HELPERS` and add `TEMPLATE_FILTERS`.** `VENTO_HELPERS` has to match the registry of the engine, which the script checks. `TEMPLATE_FILTERS` is `[...VENTO_HELPERS, ...TEMPLATE_STRING_METHODS]`. Registering the five methods as filters of the engine instead would make both lists equal, but it changes the engine for one purpose only.

**Derive the refused names, and ask at the time of the check.** `isVariableName()` refuses a name that is in the set of `ventojs/core/reserved.js`, in `globalThis`, in `Object.prototype`, or equal to the data variable or `echo`.

- The module `reserved.js` is an export of the package with types, so the check follows the engine. If an update drops it, the type check and every test that loads `template.ts` fail.
- `in globalThis` adds the inherited names, and the globals that appear after Vento has loaded.
- `name` stays allowed, because Vento looks it up in the data even where it is a global.
- The data variable is the constant `DATA_VARIABLE`. `createTemplateEngine()` passes it to Vento, so both agree.
- `echo` is the only tag that changes how the text after it is read. A variable of this name could never be printed. Without it, the check and the tokenizer agree on the start and the end of every tag.

The globals can differ between processes and between versions of Bun. An own global that exists when Vento loads already hides the variable of the same name, so refusing it takes nothing away. Vento would bind an inherited global, or one that appears later. The check refuses these on purpose as well: which globals exist when the module loads is a detail that a template must not depend on. The test "accepts the default prompt and every variable that the server offers" fails when an update of Bun brings a global with the name of a core variable or of a variable of a built-in plugin.

**Refuse the names in every place for a variable:** alone, at the head of a chain, as the operand of `for`, `if` and `message`, and as the loop variable. Inside its loop, a loop variable with such a name works today. It is refused all the same: a use of it in the loop would have to be told apart from a use after the loop, and a loop variable `it` would hide the data from the `message` tag.

**Keep `{{ if true }}` and `{{ if false }}`.** Both are reserved words, but in this place they are constants. They switch a block on or off, and a scenario of `vento-message-tag` and its test use them. `true`, `false`, `null` and `undefined` in any other place add nothing and are refused.

**Keep `{{ break }}` and `{{ continue }}`.** Both are reserved words, but the engine treats them as tags of a loop, like `else`. Outside a loop they fail while the template is compiled, as before.

**A loop over a function is empty.** Names that pass the check can still stand for a function: a plugin may return one from `getDynamicVariables()`, or an object with one. `extraVariables` of a plugin action are strings, numbers and booleans, the preview takes its values from JSON, and lore variables and the items of the core arrays are strings. `loopsSkipFunctions()` therefore replaces `env.utils.toIterator`, which every loop calls, and returns an empty list for a function. This also covers the built-in `system.md`, and functions that an outer loop finds in an object. An error instead would stop the whole prompt because of one value. Printing a value and the filters are not covered: `{{ x }}` converts an object with its own `toString()`, and `{{ x |> trim }}` calls its own `trim()`. Only a plugin can provide such an object, and its code runs in the server anyway. No plugin of both repositories returns a function or an object; the documentation asks for data only.

**Variables of plugins and lore with a refused name.** A lore variable always starts with `lore_`, so none can have one. A plugin can declare any name for a fragment, a parameter or a dynamic variable. With a reserved name of Vento, which includes the own globals of the process, such a variable has never worked. With a name of `Object.prototype`, a fragment variable worked and is now refused, while `getDynamicVariablesWithWarnings()` has always dropped it with a warning. The plugin still loads in all cases, and the author of a template that uses the variable sees the error with the name. The documentation for plugin authors states the rule. A key of `extraVariables` with such a name has no effect.

**Report one error for each expression.** The text is `Unsafe template expression at position N: {{ … }} (<reasons>)`. The reasons are `name not allowed: x` and `filter not allowed: x; allowed: empty, escape, …`, separated by `; ` when both apply, or `role not allowed: …; allowed: "system", "user", "assistant", or a variable`. The first part is unchanged, because the lint reads the position from it.

**Fix the comment rule in the same place.** The check accepted every tag whose trimmed content starts with `#`. Vento treats only the literal `{{#` as a comment, so the check now does the same.

**Read trim markers like the engine.** The check removed a `-` also after a space, and so took `{{ - x }}` for `{{ x }}`. It now removes the `-` only directly beside the braces. The other forms never had the effect of a trim marker.

**The lint compiles only sources that pass the check.** `compile()` gets the same guarantee as `runString()`: every source passes the check first. The route wraps the text of a message card before it calls `lintTemplate()`, which checks and compiles this one string, so both see the same text and the same positions. The catalog is not built for a refused source either, because the names in a refused tag are not variables. The user sees nested messages and unknown variables after correcting the refused tags. The other callers of the engine (preview, lore, fragments, template override) check first as well. The built-in `system.md` is the only text that is rendered without a check.

**State the reason, or give the hint.** The hint about named variables fits a tag that includes a file or computes a value. An error with a reason in parentheses explains itself and gets no hint. The check therefore also states a reason for every refused role, which the compiler explained before, and for a name that starts with `__`. The reader added the same hint a second time to every such error; it now shows the message of the server.

**Compare the check with the tokenizer in a test.** The test "sees every tag that Vento compiles" builds all sequences of up to four fragments of tags. For each one that the check accepts, it reads the tokens of the engine and compares them with a fixed list of the allowed tags. An update of Vento that splits a template differently fails there.

The spec `lore-vento-rendering` demanded that a corpus renders as before a past change, and used the filter `upper`, which does not exist. The spec `vento-error-handling` expected the engine to report a missing filter. The spec `vento-message-tag` accepted every identifier as a role. All three contradict the new rules, and the deltas correct them.

## Risks / Trade-offs

- [A user has a saved template with another filter or with such a loop variable] → The error in the chat, in the preview and in the lint names what is refused.
- [An update of Bun adds a global with the name of a variable of an external plugin] → The engine itself would then ignore the variable without a message. The check now names it.
- `trim` on a value that is no string still fails while the prompt is rendered, with the error of the engine.
- The check looks for the end of a comment at the first `}}`, so it also reads a tag inside a comment, as before. A template with a refused name or filter there is refused.
- The names of other tags, such as `set` and `include`, stay allowed as names, because Vento reads them as variables when nothing follows. `{{ message }}` fails while the template is compiled, as before.
- The editor still offers the filters after `{{` as well, because the catalog contains them. Choosing `escape` or `unescape` there now gives an error in the lint; before, the prompt contained the source text of a function.

### Human review

A maintainer reads these texts. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- In the user interface: the five descriptions in `HELPER_DOCS` of `cm-vento-complete.ts`.
- In `docs/plugin-dev/security.md`: the list of filters, the paragraph about its source, and the rules about names, loops, comments and trim markers.
- In `docs/author/prompt-template.md`: the paragraph about names, the section "Lint diagnostics" and the other changed lines.
- In `docs/contributing/cli-scripts.md`: the line about `check-vento-helpers.ts`.
- In `docs/plugin-dev/prompt-fragments.md` and `docs/plugin-dev/discovery-and-loading.md`: the sentences about the names and values of variables.

### Patch: tests

````diff
diff --git a/reader-src/src/lib/__tests__/cm-vento-complete.test.ts b/reader-src/src/lib/__tests__/cm-vento-complete.test.ts
index a372c5a..dc4322f 100644
--- a/reader-src/src/lib/__tests__/cm-vento-complete.test.ts
+++ b/reader-src/src/lib/__tests__/cm-vento-complete.test.ts
@@ -1,6 +1,6 @@
 // Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
 import { ventoCompletionSource } from "@/lib/cm-vento-complete";
-import { VENTO_HELPERS } from "@/lib/template";
+import { TEMPLATE_FILTERS } from "@/lib/template";
 import { EditorState } from "@codemirror/state";
 import { CompletionContext } from "@codemirror/autocomplete";
 import type { VariableEntry } from "@/lib/template-api";
@@ -11,13 +11,13 @@ function makeCtx(doc: string, pos = doc.length, explicit = true): CompletionCont
 }
 
 describe("ventoCompletionSource", () => {
-  it("returns full VENTO_HELPERS list after `|>`", () => {
+  it("offers exactly the allowed filters after `|>`", () => {
     const src = ventoCompletionSource(() => []);
     const ctx = makeCtx("{{ foo |> ");
     const res = src(ctx) as { options: { label: string }[] } | null;
     expect(res).not.toBeNull();
     const labels = res!.options.map((o) => o.label).sort();
-    expect(labels).toEqual([...VENTO_HELPERS].sort());
+    expect(labels).toEqual([...TEMPLATE_FILTERS].sort());
   });
 
   it("returns variable catalog after `{{ `", () => {
diff --git a/reader-src/src/lib/__tests__/cm-vento.test.ts b/reader-src/src/lib/__tests__/cm-vento.test.ts
new file mode 100644
index 0000000..f6269e7
--- /dev/null
+++ b/reader-src/src/lib/__tests__/cm-vento.test.ts
@@ -0,0 +1,23 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+import { toCodeMirrorDiagnostic } from "@/lib/cm-vento";
+import { EditorState } from "@codemirror/state";
+import type { EditorView } from "@codemirror/view";
+
+describe("toCodeMirrorDiagnostic", () => {
+  it("shows the message of the server without an addition", () => {
+    const view = { state: EditorState.create({ doc: "a\n{{ x |> y }}" }) } as EditorView;
+    const diagnostic = toCodeMirrorDiagnostic(view, {
+      ruleId: "vento.unsafe-expression",
+      severity: "error",
+      line: 2,
+      column: 1,
+      message: "filter not allowed: y",
+    });
+    expect(diagnostic).toMatchObject({
+      from: 2,
+      severity: "error",
+      message: "filter not allowed: y",
+      source: "vento.unsafe-expression",
+    });
+  });
+});
diff --git a/tests/writer/lib/template-lint_test.ts b/tests/writer/lib/template-lint_test.ts
index a1c1396..1d394fd 100644
--- a/tests/writer/lib/template-lint_test.ts
+++ b/tests/writer/lib/template-lint_test.ts
@@ -3,12 +3,15 @@
 // SPDX-License-Identifier: AGPL-3.0-or-later
 
 import fs from "node:fs/promises";
+import { resolve } from "node:path";
 import { assert, assertEquals } from "@std/assert";
 import vento from "ventojs";
 import { makeTempDir, test } from "../../_support/harness.ts";
 import { HookDispatcher } from "../../../writer/lib/hooks.ts";
 import { PluginManager } from "../../../writer/lib/plugin-manager.ts";
+import { createTemplateEngine, validateTemplate } from "../../../writer/lib/template.ts";
 import { lintTemplate, TEMPLATE_LINT_MAX_LENGTH } from "../../../writer/lib/template-lint.ts";
+import { buildVariableCatalog } from "../../../writer/lib/template-lint-catalog.ts";
 
 function mkEnv() {
   return vento();
@@ -74,8 +77,97 @@ test("lintTemplate: parse error surfaces as vento.parse-error", async () => {
       pluginManager: pm,
       playgroundDir: tmp,
     });
-    assert(diagnostics.some((d) => d.ruleId.startsWith("vento.")));
-    assert(diagnostics.some((d) => d.severity === "error"));
+    assertEquals(
+      diagnostics.map((d) => [d.ruleId, d.severity]),
+      [["vento.parse-error", "error"]],
+    );
+  } finally {
+    await fs.rm(tmp, { recursive: true });
+  }
+});
+
+test("lintTemplate: compiles only a source that passes the check", async () => {
+  const { pm, tmp } = await mkPM();
+  const ventoEnv = createTemplateEngine(pm).ventoEnv;
+  const compile = ventoEnv.compile.bind(ventoEnv);
+  const compiled: string[] = [];
+  ventoEnv.compile = (source, ...rest) => {
+    compiled.push(source);
+    return compile(source, ...rest);
+  };
+  ventoEnv.runString = () => {
+    throw new Error("the lint rendered a template");
+  };
+  const lint = (source: string) =>
+    lintTemplate({
+      source,
+      templatePath: "system.md",
+      kind: "system",
+      ventoEnv,
+      pluginManager: pm,
+      playgroundDir: tmp,
+    });
+  const nested = `{{ message "system" }}\n{{ message "user" }}x{{ /message }}\n{{ /message }}`;
+  try {
+    // Every refused tag is reported, and nothing that only the compiler or the catalog finds.
+    const refused = await lint(
+      `${nested}\n{{ unknown_var_xyz }}{{ set x = 1 }}\n {{ user_input |> upper }}\n{{ message "robot" }}`,
+    );
+    assertEquals(
+      refused.map(({ ruleId, severity, line, column }) => [ruleId, severity, line, column]),
+      [
+        ["vento.unsafe-expression", "error", 4, 22],
+        ["vento.unsafe-expression", "error", 5, 2],
+        ["vento.unsafe-expression", "error", 6, 1],
+      ],
+    );
+    assertEquals(compiled, []);
+
+    const accepted = await lint(`{{ unknown_var_xyz }}`);
+    assertEquals(
+      accepted.map(({ ruleId }) => ruleId),
+      ["vento.unknown-variable"],
+    );
+    const found = await lint(nested);
+    assertEquals(
+      found.map(({ ruleId, line, column }) => [ruleId, line, column]),
+      [["vento.message-nested", 2, 1]],
+    );
+    const roleless = await lint("a\n{{ message }}x{{ /message }}");
+    assertEquals(
+      roleless.map(({ ruleId, line }) => [ruleId, line]),
+      [["vento.message-invalid-role", 2]],
+    );
+    assertEquals(compiled.length, 3);
+  } finally {
+    await fs.rm(tmp, { recursive: true });
+  }
+});
+
+test("lintTemplate: gives the hint only when the error states no reason", async () => {
+  const { pm, tmp } = await mkPM();
+  try {
+    for (const [source, hint] of [
+      ["{{ include './x.md' }}", true],
+      ["{{> 1 + 1 }}", true],
+      ["{{ set x = 1 }}", true],
+      ["{{ user.name }}", true],
+      ["{{ user_input |> upper }}", false],
+      ["{{ process }}", false],
+      ["{{ __messageState }}", false],
+      ['{{ message "robot" }}', false],
+    ] as const) {
+      const [diagnostic] = await lintTemplate({
+        source,
+        templatePath: "system.md",
+        kind: "system",
+        ventoEnv: mkEnv(),
+        pluginManager: pm,
+        playgroundDir: tmp,
+      });
+      assertEquals(diagnostic!.message.includes("getDynamicVariables()"), hint, source);
+      assertEquals(diagnostic!.message.includes("not allowed: "), !hint, source);
+    }
   } finally {
     await fs.rm(tmp, { recursive: true });
   }
@@ -118,3 +210,60 @@ test("lintTemplate: refuses templates over max length", async () => {
     await fs.rm(tmp, { recursive: true });
   }
 });
+
+test("lintTemplate: knows the allowed filters and names a refused filter or name", async () => {
+  const { pm, tmp } = await mkPM();
+  const lint = (source: string) =>
+    lintTemplate({
+      source,
+      templatePath: "system.md",
+      kind: "system",
+      ventoEnv: mkEnv(),
+      pluginManager: pm,
+      playgroundDir: tmp,
+    });
+  try {
+    assertEquals(await lint("{{ user_input |> trim |> toUpperCase }}"), []);
+
+    for (const [tag, reason] of [
+      ["user_input |> upper", "filter not allowed: upper"],
+      ["for x of process", "name not allowed: process"],
+    ]) {
+      const refused = (await lint(`a\n{{ ${tag} }}`)).filter(
+        (d) => d.ruleId === "vento.unsafe-expression",
+      );
+      assertEquals(refused.length, 1);
+      assertEquals([refused[0]!.line, refused[0]!.column], [2, 1]);
+      assert(refused[0]!.message.includes(reason!));
+    }
+  } finally {
+    await fs.rm(tmp, { recursive: true });
+  }
+});
+
+test("validateTemplate: accepts the default prompt and every variable that the server offers", async () => {
+  const tmp = await makeTempDir();
+  const pm = new PluginManager(resolve("plugins"), undefined, new HookDispatcher(), tmp);
+  await pm.init();
+  try {
+    assertEquals(validateTemplate(await fs.readFile("system.md", "utf8")), []);
+    for (const kind of ["system", "plugin-fragment", "lore"] as const) {
+      const { variables } = await buildVariableCatalog({
+        kind,
+        pluginManager: pm,
+        playgroundDir: tmp,
+        series: "series",
+        story: "story",
+      });
+      assertEquals(
+        variables.some((v) => v.source.startsWith("plugin-")),
+        kind !== "lore",
+      );
+      for (const { name, source } of variables) {
+        if (source !== "vento-helper") assertEquals(validateTemplate(`{{ ${name} }}`), [], name);
+      }
+    }
+  } finally {
+    await fs.rm(tmp, { recursive: true });
+  }
+});
diff --git a/tests/writer/lib/template-preview-branches_test.ts b/tests/writer/lib/template-preview-branches_test.ts
index b9bf4ef..01366dc 100644
--- a/tests/writer/lib/template-preview-branches_test.ts
+++ b/tests/writer/lib/template-preview-branches_test.ts
@@ -119,6 +119,18 @@ test("renderSystemPromptForPreview: SSTI rejection on plugin-fragment returns ma
   assertEquals(result.kind, "markdown");
   assert(result.ventoError);
   assertStringIncludes(result.ventoError!.message, "unsafe expressions");
+  assertStringIncludes(result.ventoError!.message, "getDynamicVariables()");
+
+  // The error of a refused filter explains itself.
+  const filter = await renderSystemPromptForPreview({
+    mode: "inline",
+    source: "{{ user_input |> upper }}",
+    templateKind: "plugin-fragment",
+    ventoEnv,
+    fixture: {},
+  });
+  assertStringIncludes(filter.ventoError!.message, "filter not allowed: upper");
+  assert(!filter.ventoError!.message.includes("getDynamicVariables()"));
 });
 
 test("renderSystemPromptForPreview: current/system safePath null → ventoError", async () => {
diff --git a/tests/writer/lib/template_test.ts b/tests/writer/lib/template_test.ts
index de9b0ec..5c8a54c 100644
--- a/tests/writer/lib/template_test.ts
+++ b/tests/writer/lib/template_test.ts
@@ -16,9 +16,10 @@
 import fs from "node:fs/promises";
 import { join } from "node:path";
 import process from "node:process";
-import { assert, assertEquals, assertExists, assertMatch } from "@std/assert";
+import { assert, assertEquals, assertExists, assertMatch, assertStringIncludes } from "@std/assert";
 import { test } from "../../_support/harness.ts";
 import { createTemplateEngine, validateTemplate } from "../../../writer/lib/template.ts";
+import { TEMPLATE_FILTERS } from "../../../writer/lib/vento-helpers.ts";
 import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
 import { PLAYGROUND_DIR } from "../../../writer/lib/config.ts";
 
@@ -37,7 +38,10 @@ test("validateTemplate", async (t) => {
     });
 
     await t.step("allows pipe filters", () => {
-      assertEquals(validateTemplate("{{ variable |> filter }}"), []);
+      assertEquals(validateTemplate("{{ variable |> trim }}"), []);
+      for (const name of TEMPLATE_FILTERS) {
+        assertEquals(validateTemplate(`{{- variable |>${name}\n|> trim -}}`), [], name);
+      }
     });
 
     await t.step("rejects includes (file-inclusion vector)", () => {
@@ -46,13 +50,24 @@ test("validateTemplate", async (t) => {
     });
 
     await t.step("allows comments", () => {
-      assertEquals(validateTemplate("{{ # this is a comment }}"), []);
+      assertEquals(validateTemplate("{{# this is a comment #}}"), []);
+      assertEquals(validateTemplate("{{#- {{ inside }} -#}}"), []);
     });
 
     await t.step("allows else", () => {
       assertEquals(validateTemplate("{{ if x }}a{{ else }}b{{ /if }}"), []);
     });
 
+    await t.step("allows break and continue, which are tags of a loop", () => {
+      assertEquals(validateTemplate("{{ if x }}{{ continue }}{{ /if }}{{- break -}}"), []);
+      assertEquals(validateTemplate("{{ for x of break }}{{ /for }}").length, 1);
+    });
+
+    await t.step("allows an if with a constant, which switches a block on or off", () => {
+      assertEquals(validateTemplate("{{ if false }}a{{ /if }}{{- if true -}}b{{ /if }}"), []);
+      assertEquals(validateTemplate("{{ false }}").length, 1);
+    });
+
     await t.step("allows Vento whitespace-trim markers on if/var/end tags", () => {
       assertEquals(
         validateTemplate("{{- if polish_instruction }}x{{ polish_instruction }}{{- /if }}"),
@@ -65,6 +80,105 @@ test("validateTemplate", async (t) => {
   });
 
   await t.step("unsafe expressions rejected", async (t) => {
+    await t.step("rejects a filter that is not on the list, also in a chain", () => {
+      for (const name of ["String", "constructor", "toString", "at", "upper"]) {
+        for (const chain of [name, `trim |> ${name}`, `${name} |> trim`, `\n${name}\n`]) {
+          const errors = validateTemplate(`x {{ variable |> ${chain} }}`);
+          assertEquals(errors.length, 1, chain);
+          assertMatch(errors[0]!, /^Unsafe template expression at position 2: /);
+          assertStringIncludes(errors[0]!, `filter not allowed: ${name}; allowed: empty, `);
+        }
+      }
+    });
+
+    await t.step("rejects a name that cannot be a variable, in every place for one", () => {
+      const names = ["process", "fetch", "this", "it", "echo", "constructor", "addEventListener"];
+      for (const name of names) {
+        const tags = [
+          name,
+          `- ${name} -`,
+          `${name} |> trim`,
+          `if ${name}`,
+          `message ${name}`,
+          `for x of ${name}`,
+          `for ${name} of items`,
+        ];
+        for (const tag of tags) {
+          const errors = validateTemplate(`x {{${tag}}}`);
+          assertEquals(errors.length, 1, tag);
+          assertMatch(errors[0]!, /^Unsafe template expression at position 2: /);
+          assertStringIncludes(errors[0]!, `(name not allowed: ${name})`);
+        }
+      }
+      const both = validateTemplate("{{ process |> String }}");
+      assertEquals(both.length, 1);
+      assertStringIncludes(both[0]!, "(name not allowed: process; filter not allowed: String; ");
+    });
+
+    await t.step("names a role that is not allowed, and an internal name", () => {
+      for (const [tag, reason] of [
+        ...['"robot"', "'user'", "a.role", "f()", '"user" |> trim'].map((role) => [
+          `message ${role}`,
+          `role not allowed: ${role}; allowed: "system", "user", "assistant", or a variable`,
+        ]),
+        ["x |> __y", "name not allowed: __y"],
+      ]) {
+        const errors = validateTemplate(`{{ ${tag} }}`);
+        assertEquals(errors.length, 1, tag);
+        assertStringIncludes(errors[0]!, `(${reason})`);
+      }
+    });
+
+    await t.step("rejects every own or inherited name of the global object", () => {
+      const accepted: string[] = [];
+      for (let o: object | null = globalThis; o; o = Object.getPrototypeOf(o)) {
+        for (const name of Object.getOwnPropertyNames(o)) {
+          if (validateTemplate(`{{ for x of ${name} }}{{ /for }}`).length === 0)
+            accepted.push(name);
+        }
+      }
+      assertEquals(
+        accepted.filter((name) => name !== "name"),
+        [],
+      );
+    });
+
+    await t.step(
+      "allows `name`, which Vento looks up in the data even where it is a global",
+      () => {
+        const own = Object.getOwnPropertyDescriptor(globalThis, "name");
+        Object.defineProperty(globalThis, "name", { value: "global", configurable: true });
+        try {
+          assertEquals(validateTemplate("{{ name }}"), []);
+        } finally {
+          if (own) Object.defineProperty(globalThis, "name", own);
+          else delete (globalThis as Record<string, unknown>).name;
+        }
+      },
+    );
+
+    await t.step("rejects a global that appears after Vento has loaded", () => {
+      const globals = globalThis as Record<string, unknown>;
+      assertEquals(validateTemplate("{{ late_global }}"), []);
+      globals.late_global = 1;
+      try {
+        assertEquals(validateTemplate("{{ late_global }}").length, 1);
+      } finally {
+        delete globals.late_global;
+      }
+    });
+
+    await t.step("rejects a dash that Vento would not treat as a trim marker", () => {
+      for (const tag of [" - x ", " x - ", " -if x ", " - x |> trim ", " x |> trim - ", " -/if "]) {
+        assertEquals(validateTemplate(`{{${tag}}}`).length, 1, tag);
+      }
+    });
+
+    await t.step("rejects a comment that Vento would compile", () => {
+      assertEquals(validateTemplate("{{ # text }}").length, 1);
+      assertEquals(validateTemplate("{{-# text }}").length, 1);
+    });
+
     await t.step("rejects process.env access", () => {
       const errors = validateTemplate("{{ process.env.SECRET }}");
       assertEquals(errors.length, 1);
@@ -106,6 +220,58 @@ test("validateTemplate", async (t) => {
   });
 });
 
+test("validateTemplate: sees every tag that Vento compiles", () => {
+  const { ventoEnv } = createTemplateEngine({} as PluginManager);
+  const fragments = [
+    "{{",
+    "}}",
+    "{{#",
+    "#}}",
+    "{{-",
+    "-}}",
+    "{",
+    "}",
+    " ",
+    " - ",
+    "\u2028",
+    "x",
+    "|> trim",
+    "{{ echo }}",
+    "{{ /echo }}",
+    "{{ if x }}",
+    "{{ /if }}",
+    "{{ process }}",
+  ];
+  // The fragments can form no other allowed tag. An empty one does not compile.
+  const allowedTag = /^(?:x*|if x|\/if)$/;
+  let templates = [""];
+  let compiled = 0;
+  for (let length = 1; length <= 4; length++) {
+    templates = templates.flatMap((start) => fragments.map((fragment) => start + fragment));
+    for (const template of templates) {
+      if (validateTemplate(template).length > 0) continue;
+      let tokens: ReturnType<typeof ventoEnv.tokenize>;
+      try {
+        tokens = ventoEnv.tokenize(template);
+      } catch {
+        continue; // Vento cannot compile it.
+      }
+      if (tokens.at(-1)![0] !== "string") continue; // Vento reports an unclosed tag.
+      if (tokens.some(([type]) => type === "tag")) compiled++;
+      for (const [type, code] of tokens) {
+        if (type === "tag") assert(allowedTag.test(code), template);
+        if (type === "filter") assertEquals(code, "trim", template);
+      }
+    }
+  }
+  assert(compiled > 1000, `only ${compiled} templates have a tag`);
+
+  // Vento looks for the end of `echo` in the raw text, also where the check reads a comment.
+  const echo = "{{ echo }}a{{# {{ /echo }}";
+  assertEquals(ventoEnv.tokenize(echo).filter(([type]) => type === "tag").length, 2);
+  assertEquals(validateTemplate(echo).length, 1);
+});
+
 test("createTemplateEngine", async (t) => {
   const mockPluginManager = {
     getPromptVariables: async () => ({ variables: {}, fragments: [] }),
@@ -147,6 +313,17 @@ test("createTemplateEngine", async (t) => {
     assertEquals(result.error!.expressions!.length, 1);
   });
 
+  await t.step("templateOverride with a refused filter or name lists the tags", async () => {
+    const { renderSystemPrompt } = createTemplateEngine(mockPluginManager);
+    const { messages, error } = await renderSystemPrompt("test-series", undefined, {
+      templateOverride: `{{ message "user" }}{{ user_input |> nofilter }}{{ process }}{{ /message }}`,
+    });
+    assertEquals(messages, []);
+    assertEquals(error!.expressions!.length, 2);
+    assertStringIncludes(error!.expressions![0]!, "filter not allowed: nofilter");
+    assertStringIncludes(error!.expressions![1]!, "name not allowed: process");
+  });
+
   await t.step(
     "renders the bundled polish template (trim markers + directive) via the production override path",
     async () => {
@@ -185,6 +362,30 @@ test("createTemplateEngine", async (t) => {
     assertEquals(typeof engine.ventoEnv.runString, "function");
   });
 
+  await t.step("a name that JavaScript defines in a function stands for the data", async () => {
+    const { ventoEnv } = createTemplateEngine(mockPluginManager);
+    const template = "{{ arguments }}{{ for x of arguments }}{{ x }}{{ /for }}";
+    assertEquals(validateTemplate(template), []);
+    assertEquals((await ventoEnv.runString(template, {})).content, "");
+    assertEquals((await ventoEnv.runString(template, { arguments: ["a"] })).content, "aa");
+  });
+
+  await t.step("a loop does not call a function that the data contains", async () => {
+    let calls = 0;
+    const list = () => {
+      calls++;
+      return ["called"];
+    };
+    const { ventoEnv } = createTemplateEngine(mockPluginManager);
+    const { content } = await ventoEnv.runString(
+      "{{ for x of list }}{{ x }}{{ /for }}" +
+        "{{ for x of nested }}[{{ for y of x }}{{ y }}{{ /for }}]{{ /for }}",
+      { list, nested: { a: list, b: ["b"], c: "cd" } },
+    );
+    assertEquals(content, "[][b][cd]");
+    assertEquals(calls, 0);
+  });
+
   await t.step("plugin variables are passed to template", async () => {
     const pluginMgr = {
       getPromptVariables: async () => ({
@@ -545,27 +746,59 @@ test("lore Vento rendering", async (t) => {
   });
 
   await t.step(
-    "whitelist parity: legitimate lore constructs pass validateTemplate and are not downgraded",
-    () => {
+    "whitelist parity: legitimate lore constructs pass validateTemplate and render",
+    async () => {
       // Regression corpus — every construct legitimate lore may use MUST pass
       // the whitelist so render-time enforcement never downgrades safe lore.
-      const corpus = [
-        "{{ series_name }}",
-        "{{ lore_character }}",
-        "{{ lore_character |> upper }}",
-        "{{ lore_character |> upper |> trim }}",
-        "{{ for x of items }}{{ x }}{{ /for }}",
-        "{{ if enabled }}on{{ else }}off{{ /if }}",
-        `{{ message "user" }}hi{{ /message }}`,
-        "{{ message role }}hi{{ /message }}",
-        "{{# a comment #}}",
+      const corpus: [body: string, rendered: string][] = [
+        ["{{ series_name }}", "fantasy"],
+        ["{{ lore_character }}", " Alice "],
+        ["{{ lore_character |> toUpperCase }}", " ALICE "],
+        ["{{ lore_character |> toUpperCase |> trim }}", "ALICE"],
+        ["{{ for x of items }}{{ x }}{{ /for }}", "ab"],
+        ["{{ if enabled }}on{{ else }}off{{ /if }}", "off"],
+        [`{{ message "user" }}hi{{ /message }}`, "\u0000MSG_n_0\u0000"],
+        ["{{ message role }}hi{{ /message }}", "\u0000MSG_n_0\u0000"],
+        ["{{# a comment #}}", ""],
+        ["{{ if true }}on{{ /if }}{{ if false }}off{{ /if }}", "on"],
+        ["{{ for x of items }}{{ x }}{{ break }}{{ /for }}", "a"],
+        ["{{ for x of items }}{{ continue }}{{ x }}{{ /for }}", ""],
+        ["a {{- series_name -}} b", "afantasyb"],
       ];
-      for (const body of corpus) {
+      const { ventoEnv } = createTemplateEngine(mockLorePluginManager);
+      for (const [body, rendered] of corpus) {
         assertEquals(validateTemplate(body), [], `corpus construct should pass whitelist: ${body}`);
+        const { content } = await ventoEnv.runString(body, {
+          series_name: "fantasy",
+          lore_character: " Alice ",
+          items: ["a", "b"],
+          enabled: false,
+          role: "user",
+          __messageState: { nonce: "n", messages: [] },
+        });
+        assertEquals(content, rendered, body);
       }
     },
   );
 
+  await t.step("a message tag in lore leaves the text of the passage as it is", async () => {
+    const body = `{{ message "user" }}hi{{ /message }}`;
+    await fs.writeFile(
+      join(loreDir, "message.md"),
+      `---\ntags: [with_message]\npriority: 10\nenabled: true\n---\n${body}`,
+    );
+    try {
+      const { renderSystemPrompt } = createTemplateEngine(mockLorePluginManager);
+      const result = await renderSystemPrompt("fantasy", undefined, {
+        templateOverride: `{{ message "user" }}{{ lore_with_message }}{{ /message }}`,
+      });
+      assertEquals(result.error, null);
+      assertEquals(result.messages, [{ role: "user", content: body }]);
+    } finally {
+      await fs.rm(join(loreDir, "message.md"));
+    }
+  });
+
   await t.step("pipe-filter chain in lore renders normally (not downgraded)", async () => {
     await fs.writeFile(
       join(loreDir, "piped.md"),
diff --git a/tests/writer/routes/templates_test.ts b/tests/writer/routes/templates_test.ts
index 036202d..fe6192c 100644
--- a/tests/writer/routes/templates_test.ts
+++ b/tests/writer/routes/templates_test.ts
@@ -343,6 +343,20 @@ test({
           ndiags.filter((d) => d.ruleId === "vento.message-nested").map((d) => d.line),
           [2],
         );
+
+        // A refused tag is reported at its place in the submitted source. Nothing is compiled, so
+        // the nested message is reported once the source passes the check.
+        const refused = await makeRequest(app, "POST", "/api/templates/lint", {
+          kind: "prompt-message-body",
+          role: "user",
+          source: `{{ message "user" }}hi{{ /message }}\n  {{ set x = 1 }}`,
+        });
+        assertEquals(refused.status, 200);
+        const rdiags = refused.body.diagnostics as Array<Record<string, unknown>>;
+        assertEquals(
+          rdiags.map((d) => [d.ruleId, d.line, d.column]),
+          [["vento.unsafe-expression", 2, 3]],
+        );
       });
 
       await t.step(
````

### Patch: code

````diff
diff --git a/reader-src/src/lib/cm-vento-complete.ts b/reader-src/src/lib/cm-vento-complete.ts
index 0498b01..c887c7a 100644
--- a/reader-src/src/lib/cm-vento-complete.ts
+++ b/reader-src/src/lib/cm-vento-complete.ts
@@ -16,7 +16,7 @@
 /**
  * CodeMirror 6 completion source for Vento templates. Two trigger sites:
  *
- *  • After `|>`  → list every entry of `VENTO_HELPERS` with a short doc.
+ *  • After `|>`  → list every entry of `TEMPLATE_FILTERS` with a short doc.
  *  • After `{{` or `{{-` (in tag opening context) → list the variable catalog
  *    passed in by the caller, each entry attributed to its source
  *    (core / lore / plugin-fragment / plugin-dynamic / vento-helper).
@@ -29,13 +29,18 @@ import {
   type CompletionResult,
   type CompletionSource,
 } from "@codemirror/autocomplete";
-import { VENTO_HELPERS, type VentoHelper } from "@/lib/template";
+import { TEMPLATE_FILTERS, type TemplateFilter } from "@/lib/template";
 import type { VariableEntry } from "@/lib/template-api";
 
-const HELPER_DOCS: Record<VentoHelper, string> = {
+const HELPER_DOCS: Record<TemplateFilter, string> = {
   empty: "若值為 null/undefined/空字串/空陣列/空物件則回傳指定預設值，否則回傳原值。",
   escape: "將值轉換為 HTML 實體（&、<、>、\"、' → &amp; 等）。",
   unescape: "將 HTML 實體還原為原始字元。",
+  trim: "移除字串前後的空白與換行。",
+  trimStart: "移除字串開頭的空白與換行。",
+  trimEnd: "移除字串結尾的空白與換行。",
+  toUpperCase: "將字串中的字母轉為大寫。",
+  toLowerCase: "將字串中的字母轉為小寫。",
 };
 
 const SOURCE_BADGE: Record<VariableEntry["source"], string> = {
@@ -48,7 +53,7 @@ const SOURCE_BADGE: Record<VariableEntry["source"], string> = {
 };
 
 function helperCompletions(): Completion[] {
-  return VENTO_HELPERS.map((name) => ({
+  return TEMPLATE_FILTERS.map((name) => ({
     label: name,
     type: "function",
     detail: "vento-helper",
diff --git a/reader-src/src/lib/cm-vento.ts b/reader-src/src/lib/cm-vento.ts
index 80197c7..21fbde6 100644
--- a/reader-src/src/lib/cm-vento.ts
+++ b/reader-src/src/lib/cm-vento.ts
@@ -35,9 +35,6 @@ import type { Diagnostic } from "@/lib/template-api";
 
 const FORBIDDEN_KEYWORDS = new Set(["set", "/set", "include"]);
 
-export const VENTO_FORBIDDEN_HINT =
-  "使用 `{{> include }}` 是不允許的；改用主模板具名變數、plugin promptFragments 或 getDynamicVariables() 注入內容";
-
 interface VentoState {
   inTag: boolean;
   /** First non-whitespace token inside the current tag has been seen. */
@@ -178,8 +175,7 @@ export function toCodeMirrorDiagnostic(view: EditorView, d: Diagnostic): CmDiagn
     from,
     to,
     severity: d.severity === "error" ? "error" : d.severity === "warning" ? "warning" : "info",
-    message:
-      d.message + (d.ruleId === "vento.unsafe-expression" ? `\n${VENTO_FORBIDDEN_HINT}` : ""),
+    message: d.message,
     source: d.ruleId,
   };
 }
diff --git a/reader-src/src/lib/template.ts b/reader-src/src/lib/template.ts
index d08fb36..26c648c 100644
--- a/reader-src/src/lib/template.ts
+++ b/reader-src/src/lib/template.ts
@@ -28,3 +28,18 @@ export const VENTO_HELPERS = ["empty", "escape", "unescape"] as const;
 
 /** Union type of valid Vento helper names. */
 export type VentoHelper = (typeof VENTO_HELPERS)[number];
+
+/** Mirror of `TEMPLATE_STRING_METHODS` in `writer/lib/vento-helpers.ts`. */
+export const TEMPLATE_STRING_METHODS = [
+  "trim",
+  "trimStart",
+  "trimEnd",
+  "toUpperCase",
+  "toLowerCase",
+] as const;
+
+/** Every name that the server accepts after `|>`. The editor offers exactly these. */
+export const TEMPLATE_FILTERS = [...VENTO_HELPERS, ...TEMPLATE_STRING_METHODS] as const;
+
+/** Union type of the allowed filter names. */
+export type TemplateFilter = (typeof TEMPLATE_FILTERS)[number];
diff --git a/scripts/check-vento-helpers.ts b/scripts/check-vento-helpers.ts
index a33d72d..957a1e6 100644
--- a/scripts/check-vento-helpers.ts
+++ b/scripts/check-vento-helpers.ts
@@ -4,12 +4,19 @@
 // and the frontend mirror `reader-src/src/lib/template.ts` agree with the
 // actual default filter registry exposed by ventojs at runtime. Exits
 // non-zero if any of the three lists diverge so CI/pre-commit catches
-// upstream changes or mismatched mirrors.
+// upstream changes or mismatched mirrors. The list of filters that templates may
+// use, TEMPLATE_FILTERS, also has to be the same on both sides.
 
 import process from "node:process";
 import vento from "ventojs";
-import { VENTO_HELPERS as BACKEND_HELPERS } from "../writer/lib/vento-helpers.ts";
-import { VENTO_HELPERS as FRONTEND_HELPERS } from "../reader-src/src/lib/template.ts";
+import {
+  TEMPLATE_FILTERS as BACKEND_FILTERS,
+  VENTO_HELPERS as BACKEND_HELPERS,
+} from "../writer/lib/vento-helpers.ts";
+import {
+  TEMPLATE_FILTERS as FRONTEND_FILTERS,
+  VENTO_HELPERS as FRONTEND_HELPERS,
+} from "../reader-src/src/lib/template.ts";
 
 const env = vento();
 const actual = Object.keys(env.filters).sort();
@@ -46,4 +53,13 @@ if (fail) {
   if (mirrorDrift) console.error("  backend vs frontend mirror mismatch");
   process.exit(1);
 }
+
+const allowed = [...BACKEND_FILTERS].sort();
+const offered = [...FRONTEND_FILTERS].sort();
+if (allowed.join(",") !== offered.join(",")) {
+  console.error("TEMPLATE_FILTERS drift detected");
+  console.error("  backend: ", allowed);
+  console.error("  frontend:", offered);
+  process.exit(1);
+}
 console.log(`VENTO_HELPERS in sync (${backend.length} entries):`, backend.join(", "));
diff --git a/writer/lib/template-lint-catalog.ts b/writer/lib/template-lint-catalog.ts
index 5569a0a..9a1c7b8 100644
--- a/writer/lib/template-lint-catalog.ts
+++ b/writer/lib/template-lint-catalog.ts
@@ -33,7 +33,7 @@
  */
 
 import { errorMessage } from "./errors.ts";
-import { VENTO_HELPERS } from "./vento-helpers.ts";
+import { TEMPLATE_FILTERS } from "./vento-helpers.ts";
 import { resolveLoreVariables } from "./lore.ts";
 import type { PluginManager } from "./plugin-manager.ts";
 import type { TemplateKind, VariableRef } from "./template-lint.ts";
@@ -138,10 +138,10 @@ export interface CatalogResult {
  */
 export async function buildVariableCatalog(opts: CatalogBuildOptions): Promise<CatalogResult> {
   const warnings: string[] = [];
-  const helpers: VariableRef[] = VENTO_HELPERS.map((h) => ({
+  const helpers: VariableRef[] = TEMPLATE_FILTERS.map((h) => ({
     name: h,
     source: "vento-helper" as const,
-    description: `Vento built-in pipe filter |> ${h}`,
+    description: `Pipe filter |> ${h}`,
   }));
 
   if (opts.kind === "lore") {
diff --git a/writer/lib/template-lint-check.ts b/writer/lib/template-lint-check.ts
index 8e61ed7..29d643d 100644
--- a/writer/lib/template-lint-check.ts
+++ b/writer/lib/template-lint-check.ts
@@ -123,7 +123,7 @@ export function checkUnknownVariables(
   const known = new Set<string>([...names, ...VENTO_KEYWORDS, ...optionalNames(text)]);
 
   // Walk every tag body — only simple-identifier tokens count. Pipe filters
-  // RHS are already captured as known via VENTO_HELPERS in the catalog.
+  // RHS are already captured as known via TEMPLATE_FILTERS in the catalog.
   const diagnostics: Diagnostic[] = [];
   const seen = new Set<string>();
   for (const m of text.matchAll(TAG)) {
diff --git a/writer/lib/template-lint.ts b/writer/lib/template-lint.ts
index cd11aed..785e9a5 100644
--- a/writer/lib/template-lint.ts
+++ b/writer/lib/template-lint.ts
@@ -92,13 +92,23 @@ export interface LintOptions {
   readonly pluginName?: string;
 }
 
-const REMEDIATION_HINT =
+export const REMEDIATION_HINT =
   "使用 `{{> include }}` 是不允許的；改用主模板具名變數、plugin promptFragments 或 getDynamicVariables() 注入內容";
 
+/**
+ * Whether an error of `validateTemplate()` needs `REMEDIATION_HINT`. An error about a filter, a name
+ * or a role ends with the reason in parentheses and explains itself; any other ends with the tag.
+ */
+export function needsRemediationHint(error: string): boolean {
+  return error.endsWith("}}");
+}
+
 /**
  * Full lint pipeline:
  *   1. Reject long templates (> 500 KB) up front.
  *   2. Run `validateTemplate()` (SSTI whitelist) → `vento.unsafe-expression`.
+ *      `compile()` does more than parse, so the lint compiles only a source
+ *      that passes the check. A refused one ends here.
  *   3. `ventoEnv.compile(source, "<lint>")` → parse-time `SourceError`
  *      mapped to `vento.message-nested` / `vento.message-invalid-role` /
  *      `vento.parse-error`.
@@ -131,12 +141,12 @@ export async function lintTemplate(opts: LintOptions): Promise<Diagnostic[]> {
       severity: "error",
       line: pos.line,
       column: pos.column,
-      message: `${expr} — ${REMEDIATION_HINT}`,
+      message: needsRemediationHint(expr) ? `${expr} — ${REMEDIATION_HINT}` : expr,
     });
   }
+  if (sstiErrors.length > 0) return diagnostics;
 
-  // If the source contains SSTI tokens we still attempt parse to surface
-  // message-nested errors; ventoEnv.compile() is parse-only and never executes.
+  // 2. Parse errors
   let ast: VentoTemplate | null = null;
   try {
     ast = ventoEnv.compile(source, "<lint>");
@@ -153,7 +163,7 @@ export async function lintTemplate(opts: LintOptions): Promise<Diagnostic[]> {
     });
   }
 
-  // 2. Unknown variables (warning only)
+  // 3. Unknown variables (warning only)
   if (ast) {
     try {
       const catalog = await buildVariableCatalog({
diff --git a/writer/lib/template-preview.ts b/writer/lib/template-preview.ts
index 5fbcf63..5b4c949 100644
--- a/writer/lib/template-preview.ts
+++ b/writer/lib/template-preview.ts
@@ -18,6 +18,7 @@ import { errorMessage } from "./errors.ts";
 import { join } from "node:path";
 import type { Environment as VentoEnvironment } from "ventojs/core/environment.js";
 import { validateTemplate } from "./template.ts";
+import { needsRemediationHint, REMEDIATION_HINT } from "./template-lint.ts";
 import { createLogger } from "./logger.ts";
 import type { AppDeps, BuildPromptResult, ChatMessage } from "../types.ts";
 import {
@@ -115,9 +116,6 @@ export function fixtureToContext(fixture: FixtureBag): {
   return { context, injected };
 }
 
-const REMEDIATION_HINT =
-  "使用 `{{> include }}` 是不允許的；改用主模板具名變數、plugin promptFragments 或 getDynamicVariables() 注入內容";
-
 /**
  * Pure-function preview renderer. Branches on `mode`:
  *   - `default` / `inline`: pure `runString(source, fixtureToContext(fixture))`;
@@ -133,14 +131,13 @@ export async function renderSystemPromptForPreview(args: PreviewArgs): Promise<P
   // SSTI guard — same whitelist as PUT-time, plugin-load-time, render-time.
   const sstiErrors = validateTemplate(args.source);
   if (sstiErrors.length > 0) {
+    const hint = sstiErrors.some(needsRemediationHint) ? ` — ${REMEDIATION_HINT}` : "";
     return {
       kind: args.templateKind === "system" ? "messages" : "markdown",
       ...(args.templateKind === "system" ? { messages: [] } : { content: "" }),
       variables: { injected: [] },
       ventoError: {
-        message: `Template contains unsafe expressions — ${REMEDIATION_HINT}: ${sstiErrors.join(
-          "; ",
-        )}`,
+        message: `Template contains unsafe expressions${hint}: ${sstiErrors.join("; ")}`,
       },
       fixtureUsed: args.mode,
     } as PreviewResult;
diff --git a/writer/lib/template.ts b/writer/lib/template.ts
index fd5e368..22cf3b5 100644
--- a/writer/lib/template.ts
+++ b/writer/lib/template.ts
@@ -17,6 +17,7 @@ import fs from "node:fs/promises";
 import { errorMessage } from "./errors.ts";
 import { join } from "node:path";
 import vento from "ventojs";
+import reservedNames from "ventojs/core/reserved.js";
 import type { Environment as VentoEnvironment } from "ventojs/core/environment.js";
 import type { ChatMessage, RenderOptions, RenderResult, TemplateEngine } from "../types.ts";
 import type { PluginManager } from "./plugin-manager.ts";
@@ -24,6 +25,7 @@ import { PLAYGROUND_DIR, ROOT_DIR } from "./config.ts";
 import { buildVentoError } from "./errors.ts";
 import { generateLoreVariables, resolveLoreVariables } from "./lore.ts";
 import { createLogger } from "./logger.ts";
+import { TEMPLATE_FILTERS } from "./vento-helpers.ts";
 import { findMisspelledVariables } from "./misspelled-variables.ts";
 import {
   assertHasUserMessage,
@@ -35,10 +37,40 @@ import {
 
 const log = createLogger("template");
 
+const ALLOWED_FILTERS: ReadonlySet<string> = new Set(TEMPLATE_FILTERS);
+
+/** The variable in which Vento keeps the whole data of a render, with `__messageState`. */
+const DATA_VARIABLE = "it";
+
+/**
+ * Whether `name` can stand for a value of the template data. Vento does not look up its reserved
+ * names there, among them the globals of the process. It finds a name of `Object.prototype` even
+ * when the data lacks it. `name` is a global in some runtimes, but Vento looks it up in the data.
+ * `echo` opens a block, whose text Vento reads in another way than the rest of the template.
+ */
+function isVariableName(name: string): boolean {
+  if (name === "name") return true;
+  return !(
+    name === DATA_VARIABLE ||
+    name === "echo" ||
+    reservedNames.has(name) ||
+    name in globalThis ||
+    name in Object.prototype
+  );
+}
+
+/** Vento calls a function that is the operand of a loop. This plugin makes such a loop empty. */
+function loopsSkipFunctions(env: VentoEnvironment): void {
+  const toIterator = env.utils.toIterator as (item: unknown, withKeys?: boolean) => unknown;
+  env.utils.toIterator = (item: unknown, withKeys?: boolean) =>
+    typeof item === "function" ? [] : toIterator(item, withKeys);
+}
+
 /**
  * Validate a Vento template string — only safe expressions are allowed.
  * Prevents SSTI by whitelisting: simple variables, for/if control flow,
- * pipe filters, includes, and comments.
+ * message tags, the pipe filters in `TEMPLATE_FILTERS`, and comments. A name
+ * that cannot be a variable of the template is refused in all of them.
  * @returns {string[]} Array of error messages (empty = valid)
  */
 export function validateTemplate(templateStr: string): string[] {
@@ -52,14 +84,14 @@ export function validateTemplate(templateStr: string): string[] {
     // matching. The leading/trailing `-` only controls surrounding-whitespace
     // trimming and is not part of the expression; stripping a single one on
     // each side lets safe constructs like `{{- if foo }}` / `{{- /if }}` pass
-    // the SSTI whitelist. A doubled marker (e.g. `{{-- foo }}`) leaves a
-    // residual `-` that still fails the whitelist, so this introduces no
-    // bypass.
-    const expr = match[1]!.trim().replace(/^-/, "").replace(/-$/, "").trim();
+    // the SSTI whitelist. As in Vento, a marker touches the braces: any other
+    // `-` (e.g. `{{ - foo }}`, `{{-- foo }}`) is an operator that Vento
+    // compiles, so it stays in the expression and fails the whitelist.
+    const expr = match[1]!.replace(/^-/, "").replace(/-$/, "").trim();
     if (!expr) continue;
 
-    // Vento comments
-    if (expr.startsWith("#")) continue;
+    // Vento comments. Vento knows them only by the literal `{{#`; it compiles `{{ # … }}`.
+    if (match[1]!.startsWith("#")) continue;
 
     // Reject any identifier token starting with `__` (reserved for internal
     // side-channel state such as `__messageState`). This prevents user
@@ -67,27 +99,58 @@ export function validateTemplate(templateStr: string): string[] {
     // surrounding shape (bare var, pipe chain, if/for/message operand,
     // index access, etc.).
     const identifiers = expr.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) ?? [];
-    if (identifiers.some((id) => id.startsWith("__"))) {
-      errors.push(`Unsafe template expression at position ${match.index}: {{ ${expr} }}`);
+    const internal = identifiers.filter((id) => id.startsWith("__"));
+    if (internal.length > 0) {
+      errors.push(
+        `Unsafe template expression at position ${match.index}: {{ ${expr} }} (name not allowed: ${internal.join(", ")})`,
+      );
       continue;
     }
 
     // End tags: /for, /if, /message
     if (/^\/(?:for|if|message)$/.test(expr)) continue;
-    // else
-    if (expr === "else") continue;
-    // for-of: for <ident> of <ident>
-    if (/^for\s+[a-zA-Z_]\w*\s+of\s+[a-zA-Z_]\w*$/.test(expr)) continue;
-    // if <ident>
-    if (/^if\s+[a-zA-Z_]\w*$/.test(expr)) continue;
+    // else, and the loop tags break and continue
+    if (/^(?:else|break|continue)$/.test(expr)) continue;
     // message tag with string-literal role: message "system"|"user"|"assistant"
     if (/^message\s+"(?:system|user|assistant)"$/.test(expr)) continue;
-    // message tag with bare-identifier role (runtime-validated)
-    if (/^message\s+[a-zA-Z_]\w*$/.test(expr)) continue;
-    // Simple variable: <ident>
-    if (/^[a-zA-Z_]\w*$/.test(expr)) continue;
-    // Variable with pipe filters: <ident> |> <filter> (one or more)
-    if (/^[a-zA-Z_]\w*(\s*\|>\s*[a-zA-Z_]\w*)+$/.test(expr)) continue;
+    // if with a constant: if true, if false
+    if (/^if\s+(?:true|false)$/.test(expr)) continue;
+
+    const operands =
+      // for-of: for <ident> of <ident>
+      expr.match(/^for\s+([a-zA-Z_]\w*)\s+of\s+([a-zA-Z_]\w*)$/) ??
+      // if <ident>, or message tag with bare-identifier role (runtime-validated)
+      expr.match(/^(?:if|message)\s+([a-zA-Z_]\w*)$/) ??
+      // Simple variable: <ident>, also with pipe filters: <ident> |> <filter> (one or more)
+      expr.match(/^([a-zA-Z_]\w*)(?:\s*\|>\s*[a-zA-Z_]\w*)*$/);
+    if (operands) {
+      const names = operands.slice(1).filter((name) => !isVariableName(name));
+      const filters = expr
+        .split("|>")
+        .slice(1)
+        .map((name) => name.trim())
+        .filter((name) => !ALLOWED_FILTERS.has(name));
+      const reasons: string[] = [];
+      if (names.length > 0) reasons.push(`name not allowed: ${names.join(", ")}`);
+      if (filters.length > 0) {
+        reasons.push(
+          `filter not allowed: ${filters.join(", ")}; allowed: ${TEMPLATE_FILTERS.join(", ")}`,
+        );
+      }
+      if (reasons.length === 0) continue;
+      errors.push(
+        `Unsafe template expression at position ${match.index}: {{ ${expr} }} (${reasons.join("; ")})`,
+      );
+      continue;
+    }
+    // message tag with any other role expression
+    const role = expr.match(/^message\s+([\s\S]+)$/)?.[1];
+    if (role !== undefined) {
+      errors.push(
+        `Unsafe template expression at position ${match.index}: {{ ${expr} }} (role not allowed: ${role}; allowed: "system", "user", "assistant", or a variable)`,
+      );
+      continue;
+    }
     // Include: disallowed — potential file-inclusion vector in user templates
 
     errors.push(`Unsafe template expression at position ${match.index}: {{ ${expr} }}`);
@@ -97,8 +160,9 @@ export function validateTemplate(templateStr: string): string[] {
 }
 
 export function createTemplateEngine(pluginManager: PluginManager): TemplateEngine {
-  const ventoEnv: VentoEnvironment = vento();
+  const ventoEnv: VentoEnvironment = vento({ dataVarname: DATA_VARIABLE });
   ventoEnv.use(messageTagPlugin());
+  ventoEnv.use(loopsSkipFunctions);
 
   async function renderSystemPrompt(
     series: string,
diff --git a/writer/lib/vento-helpers.ts b/writer/lib/vento-helpers.ts
index dd9ca26..ae8cc22 100644
--- a/writer/lib/vento-helpers.ts
+++ b/writer/lib/vento-helpers.ts
@@ -31,3 +31,19 @@ export const VENTO_HELPERS = ["empty", "escape", "unescape"] as const;
 
 /** Union type of valid Vento helper names. */
 export type VentoHelper = (typeof VENTO_HELPERS)[number];
+
+/**
+ * String methods that a template may use as a filter. Vento passes a filter name that is not in
+ * `ventoEnv.filters` on to a global function or to a method of the value, so a method belongs here
+ * only when it takes no argument, returns a string and leaves the value unchanged.
+ */
+export const TEMPLATE_STRING_METHODS = [
+  "trim",
+  "trimStart",
+  "trimEnd",
+  "toUpperCase",
+  "toLowerCase",
+] as const;
+
+/** Every name that `validateTemplate()` accepts after `|>`. */
+export const TEMPLATE_FILTERS = [...VENTO_HELPERS, ...TEMPLATE_STRING_METHODS] as const;
````

### Patch: docs

````diff
diff --git a/AGENTS.md b/AGENTS.md
index 349e853..ae91a0d 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -451,7 +451,7 @@ Key files:
 - **Authentication**: Passphrase via `X-Passphrase` header (HTTP) or first-message auth (WebSocket), timing-safe comparison (`timingSafeEqual` from `node:crypto`)
 - **Rate limiting**: Global 300 req/min, auth 30 req/min, chat 30 req/min, preview-prompt 60 req/min (WebSocket bypasses rate limiting)
 - **Path traversal prevention**: `isValidParam()`, `safePath()`, `isPathContained()`, `isValidPluginName()` — all enforce directory boundaries
-- **SSTI prevention**: `validateTemplate()` whitelist-only parser for user-submitted Vento templates — blocks function calls, property access, `process.env`
+- **SSTI prevention**: `validateTemplate()` whitelist-only parser for user-submitted Vento templates — blocks function calls, property access, `process.env`, every pipe filter that is not in `TEMPLATE_FILTERS` (`writer/lib/vento-helpers.ts`), and every name that cannot be a template variable (reserved words, globals, `Object.prototype`, `it`, `echo`)
 - **Frontend security**: DOMPurify on all rendered HTML, CSP via `<meta>` tag with SRI hashes
 - **HTTP hardening**: Hono secureHeaders middleware
 
diff --git a/docs/author/prompt-template.md b/docs/author/prompt-template.md
index 7d491a5..c070b3d 100644
--- a/docs/author/prompt-template.md
+++ b/docs/author/prompt-template.md
@@ -34,6 +34,8 @@
 
 除上述核心變數外，外掛亦可透過 `promptFragments` 提供額外的具名變數；後端模組也可匯出 `getDynamicVariables()` 提供動態變數。典籍變數的產生規則請見[作者 → 典籍系統][lore-codex]。
 
+有些名稱不能作為變數，也不能作為迴圈變數：JavaScript 的保留字、伺服器執行環境的全域名稱（例如 `process`、`prompt`）、`Object.prototype` 的屬性名稱（例如 `constructor`），以及 `it` 和 `echo`。模板使用這些名稱時，驗證會拒絕該標籤，並列出該名稱。完整規則請見[外掛開發者 → 安全機制][security]。
+
 ## Vento 語法
 
 ### 變數插值
@@ -108,7 +110,7 @@
 
 - **不可巢狀**：違反時 Vento 於**編譯期**丟出 `multi-message:nested`。
 - **必須至少有一則 `user` 訊息**：否則伺服器以 `multi-message:no-user-message` 回 422 RFC 9457 Problem Details，並**不會**呼叫上游 LLM API。
-- **無效角色於編譯期攔截**：字串字面量錯誤於編譯期、動態識別字錯誤於執行期。
+- **無效角色會被攔截**：若角色是清單以外的字串，白名單驗證會拒絕該標籤，並列出可用的角色。內建的 `system.md` 不經過驗證，因此會在編譯期丟出 `multi-message:invalid-role`。若角色來自變數，則在執行期檢查它的值。
 
 #### 完整多輪範例
 
@@ -154,7 +156,7 @@
 
 | 錯誤類型 | 觸發時機 | 偵測階段 |
 |---|---|---|
-| `multi-message:invalid-role` | 角色不是 `system`/`user`/`assistant` | 字串字面量於編譯期；識別字於執行期 |
+| `multi-message:invalid-role` | 角色不是 `system`/`user`/`assistant` | 內建 `system.md` 的字串字面量於編譯期；識別字於執行期。其他模板的字串字面量由白名單驗證拒絕 |
 | `multi-message:nested` | 巢狀的 `{{ message }}` 區塊 | 編譯期 |
 | `multi-message:no-user-message` | 組裝後找不到 `user` 訊息 | 渲染後 |
 | `multi-message:assembly-corrupt` | 內部哨兵索引損毀（一般不應出現） | 渲染後 |
@@ -167,7 +169,7 @@ Vento 的 `set` / `/set` / `include` 區塊指令在本專案中**已被 SSTI 
 
 - **抽出一段 Markdown 重用** → 由外掛在 `promptFragments` 宣告該檔案，指定 `variable` 名稱，模板中以 `{{ my_instructions }}` 引用。
 - **根據資料動態組裝字串** → 由外掛後端模組匯出 `getDynamicVariables()`，把計算好的字串回傳；模板僅做純插值。
-- **暫存中間結果** → 改在資料來源端處理；模板層僅允許 `|> trim` 之類的管道過濾器。
+- **暫存中間結果** → 改在資料來源端處理；模板層只能使用 `empty`、`escape`、`unescape`、`trim`、`trimStart`、`trimEnd`、`toUpperCase`、`toLowerCase` 這幾個管道過濾器。
 
 範例：
 
@@ -270,7 +272,7 @@ Vento 會把不存在的變數渲染成空白，而且不會報錯。「預覽 P
 頁面採三欄佈局：
 
 1. **左欄 — 檔案樹**：列出可編輯的 `system.md`、所有外掛的 `promptFragments[].file`、以及三層 lore 篇章（global／series／story）。外掛 fragment 節點旁顯示**唯讀**徽章。
-2. **中欄 — CodeMirror 6 編輯器**：內建 Vento tokenizer 與自動完成（從 `VENTO_HELPERS` const 取得 filter 列表）。`set` / `/set` / `include` / `{{> jsExpression }}` token 會被標為紅色錯誤。
+2. **中欄 — CodeMirror 6 編輯器**：內建 Vento tokenizer 與自動完成（從 `TEMPLATE_FILTERS` const 取得 filter 列表）。`set` / `/set` / `include` / `{{> jsExpression }}` token 會被標為紅色錯誤。
 3. **右欄 — 預覽**：對主模板與外掛片段依序列出最終的 messages 陣列；對 lore 條目回退為純 Markdown 區塊。
 
 <!-- screenshot-recipe
@@ -292,11 +294,13 @@ app_commit: 4534325
 
 ### Lint diagnostics
 
-每次編輯後，前端會把當前緩衝送到 `POST /api/templates/lint`，後端走 `ventoEnv.compile()` AST 路徑收集：
+每次編輯後，前端會把當前緩衝送到 `POST /api/templates/lint`。後端先以白名單驗證，再以 `ventoEnv.compile()` 編譯通過驗證的模板，並檢查變數名稱。若有標籤被白名單拒絕，Lint 只會回報 `vento.unsafe-expression`，修正這些標籤後才會出現其他診斷。診斷分為下列幾類：
 
-- `vento.unsafe-expression`：碰到 `set` / `/set` / `include` / `{{> jsExpression }}` 等被白名單拒絕的 token。
+- `vento.unsafe-expression`：碰到 `set` / `/set` / `include` / `{{> jsExpression }}` 等被白名單拒絕的 token、清單以外的管道過濾器、不能作為變數的名稱，或清單以外的 `message` 角色。
 - `vento.unknown-variable`：模板引用了不在 catalog 內的變數名稱。Lint 不會回報模板以 `{{ if }}` 檢查過的變數，也不會回報 `{{ for }}` 的迴圈變數。故事可能沒有使用某個標籤的篇章，因此對於不在 catalog 內的 `lore_*` 變數，Lint 只在名稱與現有變數非常接近時回報。
-- `vento.message-nested` / `vento.message-invalid-role`：`{{ message }}` 多訊息標籤的編譯期錯誤。
+- `vento.message-nested` / `vento.message-invalid-role`：巢狀的 `{{ message }}` 區塊，以及沒有寫角色的 `{{ message }}` 標籤。
+- `vento.parse-error`：其他無法編譯的情況，例如 `{{ if }}` 缺少 `{{ /if }}`。
+- `vento.long-template`：模板超過 500,000 個字元。Lint 不會檢查這個模板的內容。
 
 `POST /api/templates/lint` 支援兩種請求型態：
 
@@ -368,3 +372,4 @@ Lore 篇章在引擎中**早於**外掛 fragment 渲染，因此 lint catalog 
 [vento]: https://vento.js.org/
 [hooks]: ../plugin-dev/hooks.md
 [lore-codex]: lore-codex.md
+[security]: ../plugin-dev/security.md
diff --git a/docs/contributing/cli-scripts.md b/docs/contributing/cli-scripts.md
index 6a377ee..3d6c792 100644
--- a/docs/contributing/cli-scripts.md
+++ b/docs/contributing/cli-scripts.md
@@ -9,7 +9,7 @@
 | `podman-build-run.sh` | shell | 重建核心映像檔與外掛映像檔，並啟動 `heartreverie` 容器，整合測試流程依此啟動。需要 Linux 主機、Podman、Bun、主專案的 `.env`，以及放在主專案同一層的 `HeartReverie_Plugins`。容器不採用 `.env` 中的 `PORT`、`PLAYGROUND_DIR`、`READER_DIR` 與 `PLUGIN_DIR`。`THEME_DIR`、`PROMPT_FILE`、`LOG_FILE` 或 `LLM_LOG_FILE` 若是主機的絕對路徑，腳本會改用容器的預設路徑並顯示提示。相對路徑會原樣傳入容器；要讀寫主機上的檔案時，請使用 `playground/` 之下的路徑，例如 `playground/_prompts/night.md`。Podman 不會移除引號，請勿替路徑加上引號。若要改變主機上的連接埠，請在執行前設定環境變數 `PORT` |
 | `sync-playground.sh` | shell | 在本機的 `playground/` 與 Kubernetes Pod 之間同步故事資料 |
 | `coverage.ts` | Bun | 合併後端與前端的 lcov 報告、輸出行覆蓋率摘要，並檢查是否高於門檻 |
-| `check-vento-helpers.ts` | Bun | 校驗 `VENTO_HELPERS` 常數與後端註冊的 filter 一致 |
+| `check-vento-helpers.ts` | Bun | 校驗 `VENTO_HELPERS` 常數與後端註冊的 filter 一致，以及前後端的 `TEMPLATE_FILTERS` 清單相同 |
 | `introspect-hooks.ts` | Bun | 載入所有外掛，以 JSON 輸出後端 hook 的註冊狀況與 manifest 宣告，詳見 [Hook Inspector](../plugin-dev/hook-inspector.md) |
 | `vue-tsc.ts` | Bun | 在 Bun 上執行 `vue-tsc`，檢查前端的型別。若由 Bun 直接執行 `vue-tsc`，它不會檢查任何 `.vue` 檔案，卻仍回報成功 |
 
diff --git a/docs/plugin-dev/discovery-and-loading.md b/docs/plugin-dev/discovery-and-loading.md
index 972870c..2b99c11 100644
--- a/docs/plugin-dev/discovery-and-loading.md
+++ b/docs/plugin-dev/discovery-and-loading.md
@@ -73,6 +73,11 @@ export async function getDynamicVariables({
 - 多個 plugin 提供相同鍵時，先載入的 plugin 優先（first-loaded wins），記錄警告
 - 動態變數的優先順序低於核心變數與典籍變數（spread 在最前方）
 
+**名稱與內容：**
+
+- 變數不能取名為 JavaScript 的保留字、執行環境的全域名稱、`Object.prototype` 的屬性名稱、`it` 或 `echo`，例如 `process`、`constructor`；模板無法引用這類變數。完整規則見[安全機制](security.md)
+- 變數的值只應包含資料，也就是字串、數字、布林值，以及由這些值組成的陣列或物件。模板的迴圈不會呼叫函式
+
 若 plugin 透過 `getDynamicVariables()` 提供變數，建議同時在 `plugin.json` 的 `parameters` 陣列中宣告該變數，使 API 端點 `GET /api/plugins/parameters` 能正確列出。
 
 ## 後端外掛遷移至 Bun
diff --git a/docs/plugin-dev/prompt-fragments.md b/docs/plugin-dev/prompt-fragments.md
index a8bca27..be9e56b 100644
--- a/docs/plugin-dev/prompt-fragments.md
+++ b/docs/plugin-dev/prompt-fragments.md
@@ -17,7 +17,7 @@
 | 欄位 | 說明 |
 |------|------|
 | `file` | 片段檔案路徑（相對於 plugin 目錄） |
-| `variable` | 對應的 Vento 模板變數名稱（選填） |
+| `variable` | 對應的 Vento 模板變數名稱（選填）；[安全機制](security.md)列出不能使用的名稱 |
 | `priority` | 排序權重，數字越小越先出現（預設 100） |
 
 指定 `variable` 的片段會載入為具名變數，可在模板中以 `{{ variable_name }}` 引用。未指定 `variable` 的片段則加入 `plugin_fragments` 陣列，依 `priority` 排序後可在模板中以 `{{ for item of plugin_fragments }}` 迭代使用。
diff --git a/docs/plugin-dev/security.md b/docs/plugin-dev/security.md
index 52ca85a..e595415 100644
--- a/docs/plugin-dev/security.md
+++ b/docs/plugin-dev/security.md
@@ -17,10 +17,25 @@ Plugin 系統在多個層面實施安全防護：
 - 簡單變數引用（`{{ variable_name }}`）
 - `for ... of` 迴圈
 - `if` / `else` 條件判斷
-- Pipe filter（`|> trim`）
-- 註解（`{{# comment #}}`）
+- Pipe filter：`empty`、`escape`、`unescape`、`trim`、`trimStart`、`trimEnd`、`toUpperCase`、`toLowerCase`
+- 註解（`{{# comment #}}`），`#` 必須緊接在 `{{` 之後
+- 去除前後空白的標記（`{{- variable_name -}}`），`-` 必須緊接大括號
 
-函式呼叫、屬性存取（`.`）、`process.env` 等運算式一律被拒絕，模板大小限制為 500KB。
+函式呼叫、屬性存取（`.`）、`process.env` 等運算式，以及清單以外的 filter，一律被拒絕。模板大小限制為 500KB。
+
+filter 清單的來源是 `writer/lib/vento-helpers.ts` 的 `TEMPLATE_FILTERS`，驗證、模板檢查與編輯器的自動完成都使用它。字串方法必須不接受引數、回傳字串，並且不改變原值，才可加入這份清單。
+
+變數、`for` 的迴圈變數與走訪對象、`if` 的條件，以及 `message` 的角色，都只能使用可以作為模板變數的名稱。使用下列名稱的標籤會被拒絕，錯誤訊息會列出該名稱：
+
+- Vento 的保留名稱，也就是 JavaScript 的保留字與執行環境的全域名稱，例如 `process`、`fetch`
+- `Object.prototype` 的屬性名稱，例如 `constructor`、`toString`
+- `it`，Vento 以這個變數存放整份模板資料
+- `echo`，Vento 把它當成區塊標籤
+- 以 `__` 開頭的名稱
+
+`{{ if true }}` 與 `{{ if false }}` 例外，可以用來開啟或關閉一段內容。迴圈中的 `{{ break }}` 與 `{{ continue }}` 是標籤，也可以使用。程式會在執行時向 Vento 與執行環境取得前兩類名稱，因此不需要維護清單。
+
+迴圈不會呼叫函式。若走訪對象是函式，該迴圈不會輸出內容。
 
 ## 前端模組靜態服務
 
````
