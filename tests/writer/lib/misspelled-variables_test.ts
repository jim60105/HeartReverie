// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import { assertEquals } from "@std/assert";
import { stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { findMisspelledVariables } from "../../../writer/lib/misspelled-variables.ts";
import type { PluginManager } from "../../../writer/lib/plugin-manager.ts";
import { createStoryEngine } from "../../../writer/lib/story.ts";
import { createTemplateEngine } from "../../../writer/lib/template.ts";

const existing = ["user_input", "previous_context", "isFirstRound", "status", "lore_character"];
const names = (template: string, known = existing) =>
  findMisspelledVariables(template, known).map(({ name, suggestion }) => `${name}>${suggestion}`);

test("findMisspelledVariables", async (t) => {
  await t.step("suggests the existing variable for a near match", () => {
    assertEquals(names("{{ user_inptu }} {{ user_inptu }}"), ["user_inptu>user_input"]);
    assertEquals(names("{{- lore_charcter |> trim -}}"), ["lore_charcter>lore_character"]);
    assertEquals(names("{{ for x of previus_context }}{{ x }}{{ /for }}"), [
      "previus_context>previous_context",
    ]);
    assertEquals(names("{{ is_first_round }}"), ["is_first_round>isFirstRound"]);
  });

  await t.step("ignores existing names, keywords, comments and loop variables", () => {
    assertEquals(
      names(
        '{{ user_input }}{{ for statu of status }}{{ statu }}{{ /for }}{{# user_inptu #}}{{ if status }}a{{ else }}b{{ /if }}{{ message "user" }}c{{ /message }}',
      ),
      [],
    );
  });

  await t.step("ignores tags inside a comment, which Vento skips", () => {
    assertEquals(names("{{# {{ user_inptu }} #}}{{#- {{ user_inptu }} -#}}"), []);
    assertEquals(names("{{# never closed {{ user_inptu }}"), []);
    assertEquals(names("{{# {{ if user_inptu }} #}}{{ user_inptu }}"), ["user_inptu>user_input"]);
  });

  await t.step("ignores names without a near match", () => {
    assertEquals(names("{{ options }}{{ state }}{{ t_task }}"), []);
  });

  await t.step("ignores a name that the template tests with if", () => {
    assertEquals(names("{{ if user_inptu }}{{ user_inptu }}{{ /if }}"), []);
  });

  await t.step("ignores short or numbered names that differ by design", () => {
    assertEquals(names("{{ abd }}", ["abc"]), []);
    assertEquals(names("{{ lore_hall }}", ["lore_all"]), []);
    assertEquals(names("{{ lore_female }}", ["lore_male"]), []);
    assertEquals(names("{{ lore_chapter_2 }}", ["lore_chapter_1"]), []);
    assertEquals(names("{{ lore_chapter_2 }}{{ chapter_2 }}", ["lore_chapter", "chapter"]), []);
  });
});

test("a misspelt variable is reported and logged and leaves the prompt alone", async () => {
  const pluginManager = {
    getPromptVariables: async () => ({ variables: {}, fragments: [] }),
    getDynamicVariables: async () => ({}),
    getStripTagPatterns: () => null,
  } as unknown as PluginManager;
  const { renderSystemPrompt } = createTemplateEngine(pluginManager);
  const engine = createStoryEngine(
    pluginManager,
    (path) => path,
    renderSystemPrompt,
    new HookDispatcher(),
  );
  const warnings: string[] = [];
  using _warn = stub(console, "warn", (...args: unknown[]) => {
    warnings.push(args.join(" "));
  });
  const result = await engine.buildPromptFromStory(
    "series",
    "story",
    await makeTempDir(),
    "hello",
    '{{ message "user" }}[{{ user_inptu }}{{ from_a_missing_plugin }}]{{ /message }}',
  );
  assertEquals(result.ventoError, null);
  assertEquals(result.messages, [{ role: "user", content: "[]" }]);
  assertEquals(result.misspelledVariables, [{ name: "user_inptu", suggestion: "user_input" }]);
  const logged = warnings.filter((line) => line.includes("user_inptu"));
  assertEquals(logged.length, 1);
  assertEquals(logged[0]!.includes("user_input"), true);
  assertEquals(warnings.join().includes("from_a_missing_plugin"), false);
});
