// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// `validateTemplate()` is a security boundary: a tag that Vento compiles must be a tag that the
// check has seen.

import tokenize from "ventojs/core/tokenizer.js";
import { assert, assertEquals } from "@std/assert";
import { stub } from "@std/testing/mock";
import { chapter, forPrompt, sharedTags } from "../../../reader-src/src/__tests__/strip-tags.ts";
import { test } from "../../_support/harness.ts";
import { getStripTagPatterns } from "../../../writer/lib/plugin-strip-tags.ts";
import { templateTags, validateTemplate } from "../../../writer/lib/template.ts";

test("prompt stripping scopes flags and keeps display-only history beside an invalid rule", () => {
  const manifest = {
    name: "flags",
    displayName: "Flags",
    version: "1.0.0",
    promptStripTags: [...sharedTags, "/keep|\\k<missing>/", "prompt"],
    displayStripTags: [...sharedTags, "screen"],
  };
  const warning = stub(console, "warn", () => {});
  try {
    const pattern = getStripTagPatterns(new Map([[manifest.name, { manifest }]]));
    assert(pattern);
    assertEquals(chapter.replace(pattern, ""), forPrompt);
    assert(warning.calls.length > 0);
  } finally {
    warning.restore();
  }
});

/** The definition of a tag, which is too slow for a text with many `{{` and no `}}`. */
const TAG = /\{\{([\s\S]*?)\}\}/g;

/** All texts of up to `depth` parts. */
function* texts(parts: readonly string[], depth: number, start = ""): Generator<string> {
  yield start;
  if (depth === 0) return;
  for (const part of parts) yield* texts(parts, depth - 1, start + part);
}

test("templateTags() finds the same tags as the pattern", () => {
  let count = 0;
  for (const text of texts(["{", "}", "x"], 10)) {
    const expected = [...text.matchAll(TAG)].map((m) => ({ content: m[1]!, index: m.index }));
    const actual = [...templateTags(text)];
    // Compare without assertEquals() first, which is slow for this many texts.
    if (JSON.stringify(actual) !== JSON.stringify(expected)) assertEquals(actual, expected, text);
    count += expected.length;
  }
  assert(count > 0);
});

test("Vento finds no tag in an accepted template that the check did not see", () => {
  const signs = ["{{", "}}", "a", "#", "-", '"', "`", "|>trim", "{", "}", "/", "\\", "\n"];
  // The tags that the check allows, whole and cut into pieces.
  const words = [
    ...["{{", "}}", " ", "-", '"', "if ", "/if", "else", "for a of ", "message ", '"user"', "echo"],
    ...["{{#", "#}}", "|>trim", "a"],
  ];
  let compared = 0;
  for (const parts of [signs, words]) {
    for (const text of texts(parts, 5)) {
      if (validateTemplate(text).length > 0) continue;
      const tokens = tokenize(text);
      // The last tag has no end: Vento refuses the template with "Unclosed tag".
      if (tokens.at(-1)?.[0] !== "string") continue;
      const compiled: string[] = [];
      for (const [type, content] of tokens) {
        if (type === "tag") compiled.push(content);
        // Vento splits the filters off the tag.
        else if (type === "filter") compiled.push(`${compiled.pop()}|>${content}`);
      }
      const seen = new Set(Array.from(templateTags(text), (tag) => tag.content));
      for (const tag of compiled) assert(seen.has(tag), `${JSON.stringify(text)}: ${tag}`);
      compared += compiled.length;
    }
  }
  assert(compared > 0);
});

test("the time of the check grows in proportion to the length of the template", () => {
  const cases: [text: string, errors: number][] = [
    // The pattern takes about ten seconds.
    ["{{ a ".repeat(100_000), 0],
    // A search for `}}` that starts again at each `{{` takes about as long.
    ["{{ a } ".repeat(300_000), 0],
    // No tag is skipped, however many there are and however long they are.
    ["{{ a.b }}".repeat(50_000), 50_000],
    [`{{ a.${"b".repeat(500_000)} }}`, 1],
  ];
  for (const [text, errors] of cases) {
    const start = performance.now();
    assertEquals(validateTemplate(text).length, errors);
    const elapsed = performance.now() - start;
    assert(elapsed < 2_000, `${elapsed} ms`);
  }
});
