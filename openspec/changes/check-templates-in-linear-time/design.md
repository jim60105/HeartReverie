# Design

## Context

- `validateTemplate()` is the only protection against code in templates, because Vento compiles tags to JavaScript. A tag that Vento sees and the check does not see would run unchecked.
- Vento 2.3.1 finds the end of a tag with its own tokenizer (`ventojs/core/tokenizer.js`), which knows strings, template literals and braces. The check deliberately uses the simpler rule: from `{{` to the next `}}`. Where the two differ, the check sees a shorter tag, which is then refused unless it is safe by itself.
- When the last tag of a text has no end, the check does not look at it. Vento throws "Unclosed tag" for such a text, so nothing runs.
- The expressions that run for each found tag need linear time. In 5,229,043 templates of up to six parts from the first list in the test, the check accepted 5,026,651. In none of them did Vento find a finished tag that the check had not seen.
- `TAG` in `writer/lib/template-lint-check.ts` is the same pattern. It runs only for a text that Vento has compiled, so every `{{` has an end, and it is not quadratic there.

## Goals / Non-Goals

**Goals:** time in proportion to the length of the text, with the same result for every text.

**Non-Goals:**

- Using the tokenizer of Vento for the check. It would change which templates are accepted, and the check would inherit its errors.
- Changing `template-lint-check.ts`, the list of allowed expressions, or the length limits of the routes.

## Decisions

**`indexOf` for both ends.** The lazy pattern matches from the first `{{` to the first `}}` at least two characters later, and continues after it. `indexOf("{{", position)` and `indexOf("}}", index + 2)` find the same two positions. If there is no `}}` after one `{{`, there is none after a later one either, so the search can stop. That is what makes it linear.

**A generator that the test can call.** `templateTags()` is exported, so that the test compares it with the pattern directly: for all 88,573 texts of up to ten characters from `{`, `}` and `x`. No other character affects the search.

**Compare with the tokenizer of Vento itself.** For every accepted text of up to five parts, taken once from the signs that matter to the tokenizer and once from the pieces of the allowed tags such as `/if` and `message "user"`, each tag of Vento, joined with its filters, has to be a tag that the check has seen. A Vento update that finds tags differently fails this test.

**Count the tags of long texts.** The short texts hold only a few tags. The test with the time limit therefore also counts 50,000 refused tags and checks a tag of 500,000 characters, so a search that skips one of them fails. Its longest text has single `}` and no `}}`, because a search for `}}` that starts again at each `{{` is still quick in a text without any `}`.

## Risks / Trade-offs

- [The time limit in the test depends on the machine] → The limit is 2 seconds for work that takes tens of milliseconds at most. The old pattern needs about ten.

### Patch: tests

````diff
diff --git a/tests/writer/lib/template_tags_test.ts b/tests/writer/lib/template_tags_test.ts
new file mode 100644
index 0000000..bdc062c
--- /dev/null
+++ b/tests/writer/lib/template_tags_test.ts
@@ -0,0 +1,77 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+//
+// `validateTemplate()` is a security boundary: a tag that Vento compiles must be a tag that the
+// check has seen.
+
+import tokenize from "ventojs/core/tokenizer.js";
+import { assert, assertEquals } from "@std/assert";
+import { test } from "../../_support/harness.ts";
+import { templateTags, validateTemplate } from "../../../writer/lib/template.ts";
+
+/** The definition of a tag, which is too slow for a text with many `{{` and no `}}`. */
+const TAG = /\{\{([\s\S]*?)\}\}/g;
+
+/** All texts of up to `depth` parts. */
+function* texts(parts: readonly string[], depth: number, start = ""): Generator<string> {
+  yield start;
+  if (depth === 0) return;
+  for (const part of parts) yield* texts(parts, depth - 1, start + part);
+}
+
+test("templateTags() finds the same tags as the pattern", () => {
+  let count = 0;
+  for (const text of texts(["{", "}", "x"], 10)) {
+    const expected = [...text.matchAll(TAG)].map((m) => ({ content: m[1]!, index: m.index }));
+    const actual = [...templateTags(text)];
+    // Compare without assertEquals() first, which is slow for this many texts.
+    if (JSON.stringify(actual) !== JSON.stringify(expected)) assertEquals(actual, expected, text);
+    count += expected.length;
+  }
+  assert(count > 0);
+});
+
+test("Vento finds no tag in an accepted template that the check did not see", () => {
+  const signs = ["{{", "}}", "a", "#", "-", '"', "`", "|>trim", "{", "}", "/", "\\", "\n"];
+  // The tags that the check allows, whole and cut into pieces.
+  const words = [
+    ...["{{", "}}", " ", "-", '"', "if ", "/if", "else", "for a of ", "message ", '"user"', "echo"],
+    ...["{{#", "#}}", "|>trim", "a"],
+  ];
+  let compared = 0;
+  for (const parts of [signs, words]) {
+    for (const text of texts(parts, 5)) {
+      if (validateTemplate(text).length > 0) continue;
+      const tokens = tokenize(text);
+      // The last tag has no end: Vento refuses the template with "Unclosed tag".
+      if (tokens.at(-1)?.[0] !== "string") continue;
+      const compiled: string[] = [];
+      for (const [type, content] of tokens) {
+        if (type === "tag") compiled.push(content);
+        // Vento splits the filters off the tag.
+        else if (type === "filter") compiled.push(`${compiled.pop()}|>${content}`);
+      }
+      const seen = new Set(Array.from(templateTags(text), (tag) => tag.content));
+      for (const tag of compiled) assert(seen.has(tag), `${JSON.stringify(text)}: ${tag}`);
+      compared += compiled.length;
+    }
+  }
+  assert(compared > 0);
+});
+
+test("the time of the check grows in proportion to the length of the template", () => {
+  const cases: [text: string, errors: number][] = [
+    // The pattern takes about ten seconds.
+    ["{{ a ".repeat(100_000), 0],
+    // A search for `}}` that starts again at each `{{` takes about as long.
+    ["{{ a } ".repeat(300_000), 0],
+    // No tag is skipped, however many there are and however long they are.
+    ["{{ a.b }}".repeat(50_000), 50_000],
+    [`{{ a.${"b".repeat(500_000)} }}`, 1],
+  ];
+  for (const [text, errors] of cases) {
+    const start = performance.now();
+    assertEquals(validateTemplate(text).length, errors);
+    const elapsed = performance.now() - start;
+    assert(elapsed < 2_000, `${elapsed} ms`);
+  }
+});
````

### Patch: code

````diff
diff --git a/writer/lib/template.ts b/writer/lib/template.ts
index 22cf3b5..e32d795 100644
--- a/writer/lib/template.ts
+++ b/writer/lib/template.ts
@@ -66,6 +66,29 @@ function loopsSkipFunctions(env: VentoEnvironment): void {
     typeof item === "function" ? [] : toIterator(item, withKeys);
 }
 
+/** The text between the `{{` and `}}` of a tag, and the position of its `{{`. */
+export interface TemplateTag {
+  readonly content: string;
+  readonly index: number;
+}
+
+/**
+ * Find the tags of a template: from each `{{` to the next `}}`, like the
+ * pattern `/\{\{([\s\S]*?)\}\}/g`. Unlike the pattern, which reads the rest of
+ * the text again for each `{{` without a `}}`, it reads the text only once.
+ */
+export function* templateTags(template: string): Generator<TemplateTag> {
+  let position = 0;
+  while (true) {
+    const index = template.indexOf("{{", position);
+    if (index < 0) return;
+    const end = template.indexOf("}}", index + 2);
+    if (end < 0) return;
+    yield { content: template.slice(index + 2, end), index };
+    position = end + 2;
+  }
+}
+
 /**
  * Validate a Vento template string — only safe expressions are allowed.
  * Prevents SSTI by whitelisting: simple variables, for/if control flow,
@@ -74,12 +97,9 @@ function loopsSkipFunctions(env: VentoEnvironment): void {
  * @returns {string[]} Array of error messages (empty = valid)
  */
 export function validateTemplate(templateStr: string): string[] {
-  const tagRegex: RegExp = /\{\{([\s\S]*?)\}\}/g;
   const errors: string[] = [];
-  let match: RegExpExecArray | null;
 
-  // biome-ignore lint/suspicious/noAssignInExpressions: the condition finds the next match
-  while ((match = tagRegex.exec(templateStr)) !== null) {
+  for (const { content, index } of templateTags(templateStr)) {
     // Strip Vento whitespace-trim markers (`{{-` … `-}}`) before whitelist
     // matching. The leading/trailing `-` only controls surrounding-whitespace
     // trimming and is not part of the expression; stripping a single one on
@@ -87,11 +107,11 @@ export function validateTemplate(templateStr: string): string[] {
     // the SSTI whitelist. As in Vento, a marker touches the braces: any other
     // `-` (e.g. `{{ - foo }}`, `{{-- foo }}`) is an operator that Vento
     // compiles, so it stays in the expression and fails the whitelist.
-    const expr = match[1]!.replace(/^-/, "").replace(/-$/, "").trim();
+    const expr = content.replace(/^-/, "").replace(/-$/, "").trim();
     if (!expr) continue;
 
     // Vento comments. Vento knows them only by the literal `{{#`; it compiles `{{ # … }}`.
-    if (match[1]!.startsWith("#")) continue;
+    if (content.startsWith("#")) continue;
 
     // Reject any identifier token starting with `__` (reserved for internal
     // side-channel state such as `__messageState`). This prevents user
@@ -102,7 +122,7 @@ export function validateTemplate(templateStr: string): string[] {
     const internal = identifiers.filter((id) => id.startsWith("__"));
     if (internal.length > 0) {
       errors.push(
-        `Unsafe template expression at position ${match.index}: {{ ${expr} }} (name not allowed: ${internal.join(", ")})`,
+        `Unsafe template expression at position ${index}: {{ ${expr} }} (name not allowed: ${internal.join(", ")})`,
       );
       continue;
     }
@@ -139,7 +159,7 @@ export function validateTemplate(templateStr: string): string[] {
       }
       if (reasons.length === 0) continue;
       errors.push(
-        `Unsafe template expression at position ${match.index}: {{ ${expr} }} (${reasons.join("; ")})`,
+        `Unsafe template expression at position ${index}: {{ ${expr} }} (${reasons.join("; ")})`,
       );
       continue;
     }
@@ -147,13 +167,13 @@ export function validateTemplate(templateStr: string): string[] {
     const role = expr.match(/^message\s+([\s\S]+)$/)?.[1];
     if (role !== undefined) {
       errors.push(
-        `Unsafe template expression at position ${match.index}: {{ ${expr} }} (role not allowed: ${role}; allowed: "system", "user", "assistant", or a variable)`,
+        `Unsafe template expression at position ${index}: {{ ${expr} }} (role not allowed: ${role}; allowed: "system", "user", "assistant", or a variable)`,
       );
       continue;
     }
     // Include: disallowed — potential file-inclusion vector in user templates
 
-    errors.push(`Unsafe template expression at position ${match.index}: {{ ${expr} }}`);
+    errors.push(`Unsafe template expression at position ${index}: {{ ${expr} }}`);
   }
 
   return errors;
````
