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
import { errorMessage } from "./errors.ts";
import { join } from "node:path";
import vento from "ventojs";
import reservedNames from "ventojs/core/reserved.js";
import type { Environment as VentoEnvironment } from "ventojs/core/environment.js";
import type {
  ChatMessage,
  PromptTemplate,
  RenderOptions,
  RenderResult,
  TemplateEngine,
  VentoError,
} from "../types.ts";
import type { PluginManager } from "./plugin-manager.ts";
import { PLAYGROUND_DIR, ROOT_DIR } from "./config.ts";
import { trustedDefault } from "./prompt-file.ts";
import { buildVentoError } from "./errors.ts";
import { generateLoreVariables, resolveLoreVariables } from "./lore.ts";
import { createLogger } from "./logger.ts";
import { TEMPLATE_FILTERS } from "./vento-helpers.ts";
import { findMisspelledVariables } from "./misspelled-variables.ts";
import {
  assertHasUserMessage,
  filterEmptyMessages,
  type MessageState,
  messageTagPlugin,
  splitRenderedMessages,
} from "./vento-message-tag.ts";

const log = createLogger("template");

const ALLOWED_FILTERS: ReadonlySet<string> = new Set(TEMPLATE_FILTERS);

/** The variable in which Vento keeps the whole data of a render, with `__messageState`. */
const DATA_VARIABLE = "it";

/**
 * Whether `name` can stand for a value of the template data. Vento does not look up its reserved
 * names there, among them the globals of the process. It finds a name of `Object.prototype` even
 * when the data lacks it. `name` is a global in some runtimes, but Vento looks it up in the data.
 * `echo` opens a block, whose text Vento reads in another way than the rest of the template.
 */
function isVariableName(name: string): boolean {
  if (name === "name") return true;
  return !(
    name === DATA_VARIABLE ||
    name === "echo" ||
    reservedNames.has(name) ||
    name in globalThis ||
    name in Object.prototype
  );
}

/** Vento calls a function that is the operand of a loop. This plugin makes such a loop empty. */
function loopsSkipFunctions(env: VentoEnvironment): void {
  const toIterator = env.utils.toIterator as (item: unknown, withKeys?: boolean) => unknown;
  env.utils.toIterator = (item: unknown, withKeys?: boolean) =>
    typeof item === "function" ? [] : toIterator(item, withKeys);
}

/** The text between the `{{` and `}}` of a tag, and the position of its `{{`. */
export interface TemplateTag {
  readonly content: string;
  readonly index: number;
}

/**
 * Find the tags of a template: from each `{{` to the next `}}`, like the
 * pattern `/\{\{([\s\S]*?)\}\}/g`. Unlike the pattern, which reads the rest of
 * the text again for each `{{` without a `}}`, it reads the text only once.
 */
export function* templateTags(template: string): Generator<TemplateTag> {
  let position = 0;
  while (true) {
    const index = template.indexOf("{{", position);
    if (index < 0) return;
    const end = template.indexOf("}}", index + 2);
    if (end < 0) return;
    yield { content: template.slice(index + 2, end), index };
    position = end + 2;
  }
}

/**
 * Validate a Vento template string — only safe expressions are allowed.
 * Prevents SSTI by whitelisting: simple variables, for/if control flow,
 * message tags, the pipe filters in `TEMPLATE_FILTERS`, and comments. A name
 * that cannot be a variable of the template is refused in all of them.
 * @returns {string[]} Array of error messages (empty = valid)
 */
export function validateTemplate(templateStr: string): string[] {
  const errors: string[] = [];

  for (const { content, index } of templateTags(templateStr)) {
    // Strip Vento whitespace-trim markers (`{{-` … `-}}`) before whitelist
    // matching. The leading/trailing `-` only controls surrounding-whitespace
    // trimming and is not part of the expression; stripping a single one on
    // each side lets safe constructs like `{{- if foo }}` / `{{- /if }}` pass
    // the SSTI whitelist. As in Vento, a marker touches the braces: any other
    // `-` (e.g. `{{ - foo }}`, `{{-- foo }}`) is an operator that Vento
    // compiles, so it stays in the expression and fails the whitelist.
    const expr = content.replace(/^-/, "").replace(/-$/, "").trim();
    if (!expr) continue;

    // Vento comments. Vento knows them only by the literal `{{#`; it compiles `{{ # … }}`.
    if (content.startsWith("#")) continue;

    // Reject any identifier token starting with `__` (reserved for internal
    // side-channel state such as `__messageState`). This prevents user
    // templates from reading or forging the per-render nonce, no matter the
    // surrounding shape (bare var, pipe chain, if/for/message operand,
    // index access, etc.).
    const identifiers = expr.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) ?? [];
    const internal = identifiers.filter((id) => id.startsWith("__"));
    if (internal.length > 0) {
      errors.push(
        `Unsafe template expression at position ${index}: {{ ${expr} }} (name not allowed: ${internal.join(", ")})`,
      );
      continue;
    }

    // End tags: /for, /if, /message
    if (/^\/(?:for|if|message)$/.test(expr)) continue;
    // else, and the loop tags break and continue
    if (/^(?:else|break|continue)$/.test(expr)) continue;
    // message tag with string-literal role: message "system"|"user"|"assistant"
    if (/^message\s+"(?:system|user|assistant)"$/.test(expr)) continue;
    // if with a constant: if true, if false
    if (/^if\s+(?:true|false)$/.test(expr)) continue;

    const operands =
      // for-of: for <ident> of <ident>
      expr.match(/^for\s+([a-zA-Z_]\w*)\s+of\s+([a-zA-Z_]\w*)$/) ??
      // if <ident>, or message tag with bare-identifier role (runtime-validated)
      expr.match(/^(?:if|message)\s+([a-zA-Z_]\w*)$/) ??
      // Simple variable: <ident>, also with pipe filters: <ident> |> <filter> (one or more)
      expr.match(/^([a-zA-Z_]\w*)(?:\s*\|>\s*[a-zA-Z_]\w*)*$/);
    if (operands) {
      const names = operands.slice(1).filter((name) => !isVariableName(name));
      const filters = expr
        .split("|>")
        .slice(1)
        .map((name) => name.trim())
        .filter((name) => !ALLOWED_FILTERS.has(name));
      const reasons: string[] = [];
      if (names.length > 0) reasons.push(`name not allowed: ${names.join(", ")}`);
      if (filters.length > 0) {
        reasons.push(
          `filter not allowed: ${filters.join(", ")}; allowed: ${TEMPLATE_FILTERS.join(", ")}`,
        );
      }
      if (reasons.length === 0) continue;
      errors.push(
        `Unsafe template expression at position ${index}: {{ ${expr} }} (${reasons.join("; ")})`,
      );
      continue;
    }
    // message tag with any other role expression
    const role = expr.match(/^message\s+([\s\S]+)$/)?.[1];
    if (role !== undefined) {
      errors.push(
        `Unsafe template expression at position ${index}: {{ ${expr} }} (role not allowed: ${role}; allowed: "system", "user", "assistant", or a variable)`,
      );
      continue;
    }
    // Include: disallowed — potential file-inclusion vector in user templates

    errors.push(`Unsafe template expression at position ${index}: {{ ${expr} }}`);
  }

  return errors;
}

/** Check before assembly hooks, then recheck at render time: hooks can change globals. */
export function validateSystemTemplate(template: PromptTemplate): VentoError | null {
  const restricted = typeof template === "string";
  const text = restricted ? template : template[trustedDefault];
  const tooLong = restricted && text.length > 500_000;
  const title = "Template Validation Error";
  if (tooLong || !text.trim()) {
    const message = tooLong ? "Template exceeds maximum length" : "Template cannot be blank";
    return { title, message, detail: message };
  }
  if (!restricted) return null;
  const expressions = validateTemplate(text);
  if (!expressions.length) return null;
  const message = "Template contains unsafe expressions that cannot be executed";
  return { title, message, detail: message, expressions };
}

export function createTemplateEngine(pluginManager: PluginManager): TemplateEngine {
  const ventoEnv: VentoEnvironment = vento({ dataVarname: DATA_VARIABLE });
  ventoEnv.use(messageTagPlugin());
  ventoEnv.use(loopsSkipFunctions);

  async function renderSystemPrompt(
    series: string,
    story?: string,
    {
      previousContext,
      userInput,
      isFirstRound,
      templateOverride,
      storyDir,
      chapterNumber,
      previousContent,
      chapterCount,
      extraVariables,
    }: RenderOptions = {},
  ): Promise<RenderResult> {
    const template = templateOverride ?? {
      [trustedDefault]: await fs.readFile(join(ROOT_DIR, "system.md"), "utf8"),
    };
    const error = validateSystemTemplate(template);
    if (error) return { messages: [], error };
    const restricted = typeof template === "string";
    const systemTemplate = restricted ? template : template[trustedDefault];

    // Resolve lore: raw passages + first-pass variables (snapshot for rendering context)
    const loreResolution = await resolveLoreVariables(PLAYGROUND_DIR, series, story);

    // Second pass: render each passage body through Vento with immutable snapshot context
    // Immutable snapshot: each passage render receives a fresh spread copy
    const renderContext: Record<string, unknown> = {
      ...loreResolution.variables,
      series_name: series || "",
      story_name: story || "",
    };

    const renderedPassages = await Promise.all(
      loreResolution.passages.map(async (passage) => {
        if (!passage.content || !passage.content.includes("{{")) {
          return passage;
        }
        // Defense-in-depth SSTI revalidation before execution: a body that
        // reached disk through any path (direct FS edit, imported/shared lore,
        // a future write route) MUST NOT achieve code execution at render time.
        // On violation, use the raw body (skip runString) and warn — reusing
        // the existing per-passage raw-content fallback contract.
        const sstiErrors = validateTemplate(passage.content);
        if (sstiErrors.length > 0) {
          log.warn(
            `Lore passage '${passage.relativePath}' failed SSTI revalidation, using raw content`,
            {
              passage: passage.relativePath,
              expressions: sstiErrors,
            },
          );
          return passage;
        }
        try {
          const result = await ventoEnv.runString(passage.content, { ...renderContext });
          return { ...passage, content: result.content };
        } catch (renderErr: unknown) {
          log.warn(
            `Lore passage '${passage.relativePath}' Vento render failed, using raw content`,
            {
              passage: passage.relativePath,
              error: errorMessage(renderErr),
            },
          );
          return passage;
        }
      }),
    );

    // Re-generate lore variables from rendered passage bodies
    const loreVars = generateLoreVariables(renderedPassages);

    // Collect plugin prompt variables
    const pluginVars = await pluginManager.getPromptVariables();

    // Render named-variable plugin fragments through Vento (e.g. chapter_number injection).
    // Plugin fragments are first-party and not run through validateTemplate().
    const fragmentContext: Record<string, unknown> = {
      chapter_number: chapterNumber ?? 1,
      series_name: series || "",
      story_name: story || "",
      ...loreVars,
    };

    const renderedPluginVariables: Record<string, string> = { ...pluginVars.variables };
    for (const [name, value] of Object.entries(renderedPluginVariables)) {
      if (typeof value !== "string" || !value.includes("{{")) continue;
      // Depth-defense SSTI revalidation: catch fragments that became unsafe
      // between plugin load and now (e.g. on-disk edit, hot-swap). On
      // failure skip this fragment with a warn log, mirroring
      // PluginManager.getPromptVariables() behaviour.
      const sstiErrors = validateTemplate(value);
      if (sstiErrors.length > 0) {
        const meta = pluginVars.metadata?.[name];
        log.warn(`Plugin fragment variable '${name}' failed SSTI revalidation, skipping render`, {
          variable: name,
          plugin: meta?.plugin ?? "unknown",
          file: meta?.file ?? "unknown",
          expressions: sstiErrors,
        });
        continue;
      }
      try {
        const result = await ventoEnv.runString(value, { ...fragmentContext });
        renderedPluginVariables[name] = result.content;
      } catch (renderErr: unknown) {
        const meta = pluginVars.metadata?.[name];
        log.warn(`Plugin fragment variable '${name}' Vento render failed, using raw content`, {
          variable: name,
          plugin: meta?.plugin ?? "unknown",
          file: meta?.file ?? "unknown",
          error: errorMessage(renderErr),
        });
      }
    }

    // Collect dynamic variables from plugins (e.g. status_data from state plugin)
    const dynamicVars = await pluginManager.getDynamicVariables({
      series: series || "",
      name: story || "",
      storyDir: storyDir || "",
      userInput: userInput || "",
      chapterNumber: chapterNumber ?? 1,
      previousContent: previousContent || "",
      isFirstRound: isFirstRound || false,
      chapterCount: chapterCount ?? 0,
    });

    // Per-render side-channel state for the {{ message }} tag. Hidden behind
    // a single nested object so the SSTI whitelist (which only accepts
    // simple identifiers, not member access) cannot leak the nonce or let
    // a user-supplied template forge sentinels.
    const messageState: MessageState = {
      nonce: crypto.randomUUID(),
      messages: [],
    };

    try {
      const startTime = performance.now();
      const variables = {
        ...dynamicVars,
        previous_context: previousContext || [],
        user_input: userInput || "",
        isFirstRound: isFirstRound || false,
        series_name: series || "",
        story_name: story || "",
        ...loreVars,
        ...renderedPluginVariables,
        plugin_fragments: pluginVars.fragments || [],
        ...(extraVariables ?? {}),
      };
      const result = await ventoEnv.runString(systemTemplate, {
        ...variables,
        __messageState: messageState,
      });
      const rawMessages: ChatMessage[] = splitRenderedMessages(
        result.content,
        messageState.nonce,
        messageState.messages,
      );
      const { kept: messages, droppedCount } = filterEmptyMessages(rawMessages);
      if (droppedCount > 0) {
        log.debug("Dropped empty messages from rendered template", {
          droppedCount,
          keptCount: messages.length,
        });
      }
      assertHasUserMessage(messages);
      const latencyMs = Math.round(performance.now() - startTime);
      const variableCount =
        Object.keys(loreVars).length +
        Object.keys(renderedPluginVariables).length +
        Object.keys(dynamicVars).length +
        4;
      const roleCounts: Record<ChatMessage["role"], number> = { system: 0, user: 0, assistant: 0 };
      for (const m of messages) roleCounts[m.role]++;
      log.info("Template rendered successfully", {
        latencyMs,
        variableCount,
        messageCount: messages.length,
        roleCounts,
      });
      log.debug("Template render details", {
        templatePath: restricted ? "(override)" : "system.md",
        variableNames: [
          ...Object.keys(loreVars),
          ...Object.keys(renderedPluginVariables),
          ...Object.keys(dynamicVars),
        ],
        messageCount: messages.length,
        roleCounts,
      });
      const misspelledVariables = findMisspelledVariables(systemTemplate, Object.keys(variables));
      if (misspelledVariables.length > 0) {
        log.warn("Template variables do not exist and render as empty text", {
          misspelledVariables,
        });
      }
      return { messages, error: null, misspelledVariables };
    } catch (err: unknown) {
      log.error("Template rendering failed", {
        error: errorMessage(err),
        templatePath: restricted ? "(override)" : "system.md",
      });
      return {
        messages: [],
        error: buildVentoError(
          err instanceof Error ? err : new Error(String(err)),
          join(ROOT_DIR, "system.md"),
        ),
      };
    }
  }

  return { renderSystemPrompt, validateTemplate, ventoEnv };
}
