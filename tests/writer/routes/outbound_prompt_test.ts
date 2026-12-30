// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import fs from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import type { Hono } from "@hono/hono";
import { assert, assertEquals } from "@std/assert";
import { chapter, forPrompt, sharedTags } from "../../../reader-src/src/__tests__/strip-tags.ts";
import { resetLlmTransportCache } from "../../../writer/lib/llm-transport.ts";
import { initLogger, _resetLogger } from "../../../writer/lib/logger.ts";
import { serveHttp } from "../../../writer/runtime/http.ts";
import type { ChatMessage, LlmApiMode } from "../../../writer/types.ts";
import { makeTempDir, test } from "../../_support/harness.ts";
import { authenticate, openWs, readMessage, waitForClose } from "../../_support/ws-client.ts";

const base = "https://provider.invalid/v1";
const responses = `${base}/responses`;
const completions = `${base}/chat/completions`;
const answer = "New ending";
const prior = { "001.md": chapter, "002.md": "Second" };
const history = [forPrompt, "Second"];
const wrapper = "<user_message>  old request  </user_message><prompt>private</prompt>";

const template = `
{{ message "system" }}Rules{{ /message }}
{{ if fragment }}{{ message "system" }}{{ fragment }}{{ /message }}{{ /if }}
{{ if signal }}{{ message "system" }}{{ signal }}{{ /message }}{{ /if }}
{{ if isFirstRound }}{{ message "system" }}Opening{{ /message }}{{ /if }}
{{ if absent }}unexpected{{ /if }}
{{ message "assistant" }}  {{ /message }}
{{ if hint }}{{ message "user" }}Hint{{ /message }}{{ /if }}
{{ for entry of previous_context }}{{ message "assistant" }}History:{{ entry }}{{ /message }}{{ /for }}
{{ message "user" }}Ask:{{ user_input |> toUpperCase }}{{ /message }}`;

/** The plugin controls its own hook. The manager gates fragment and dynamic variables. */
async function writePlugin(root: string) {
  const dir = join(root, "plugins", "markers");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    join(dir, "plugin.json"),
    JSON.stringify({
      name: "markers",
      displayName: "Markers",
      version: "1.0.0",
      promptStripTags: [...sharedTags, "prompt", "user_message"],
      displayStripTags: [...sharedTags, "screen"],
      backendModule: "markers.js",
      promptFragments: [{ file: "fragment.md", variable: "fragment" }],
      settingsSchema: {
        type: "object",
        "x-schema-version": 1,
        properties: { enabled: { type: "boolean" }, hint: { type: "boolean" } },
      },
    }),
  );
  await fs.writeFile(join(dir, "fragment.md"), "Chapter {{ chapter_number }}");
  await fs.writeFile(
    join(dir, "markers.js"),
    `
    export function register({ hooks, getSettings }) {
      hooks.register("prompt-assembly", async ({ previousContext }) => {
        if ((await getSettings()).enabled && previousContext.length) previousContext[0] += "!";
      });
    }
    export async function getDynamicVariables({ getSettings }) {
      return { signal: "Dynamic", hint: (await getSettings()).hint };
    }`,
  );
}

interface Scenario {
  action: "chat" | "continue" | "resend";
  source: "custom" | "default" | "override";
  enabled?: boolean;
  hint?: boolean;
  omitReasoning?: boolean;
  cap?: number;
  last?: string;
  prefill?: string;
  gap?: boolean;
  missing?: boolean;
  blank?: boolean;
  ws?: boolean;
}

/** Expected turns come from the story before rendering, without calling either builder. */
function expected(s: Scenario, number: number, entries: string[], input: string): ChatMessage[] {
  const enabled = s.enabled !== false;
  const system = [s.source, "Rules"];
  if (enabled) system.push(`Chapter ${number}`, "Dynamic");
  if (!entries.length) system.push("Opening");
  const turns: ChatMessage[] = [{ role: "system", content: system.join("\n") }];
  if (enabled && s.hint !== false) turns.push({ role: "user", content: "Hint" });
  for (const [index, text] of entries.entries()) {
    turns.push({
      role: "assistant",
      content: `History:${text}${enabled && index === 0 ? "!" : ""}`,
    });
  }
  turns.push({ role: "user", content: `Ask:${input}` });
  return turns;
}

interface Trace {
  events: string[];
  bodies: Record<string, unknown>[];
  observations: unknown[];
  urls: string[];
}

/** Record even rejected fetches, including any the caller catches. Never forward a request. */
function recorder(mode: LlmApiMode, action: Scenario["action"]): Trace {
  const urls =
    mode === "responses"
      ? [responses]
      : mode === "auto" && action !== "continue"
        ? [responses, completions]
        : [completions];
  const events: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  const observations: unknown[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    events.push(`${init?.method} ${url}`);
    assertEquals(url, urls[bodies.length]);
    assertEquals(init?.method, "POST");
    assert(typeof init?.body === "string");
    bodies.push(JSON.parse(init.body));
    if (mode === "auto" && url === responses) return new Response(null, { status: 404 });
    const stream =
      url === responses
        ? `data: {"type":"response.output_text.delta","delta":"${answer}"}\n\ndata: {"type":"response.completed","response":{"status":"completed"}}\n\n`
        : `data: {"choices":[{"delta":{"content":"${answer}"}}]}\n\ndata: [DONE]\n\n`;
    return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
  }) as typeof fetch;
  return { events, bodies, observations, urls };
}

/** Compare each actual attempt, including the first body rejected during auto fallback. */
function verifyRequests(trace: Trace, s: Scenario, model: string, turns: ChatMessage[]) {
  const { urls, bodies, events, observations } = trace;
  assertEquals(events, ["hook", ...urls.map((url) => `POST ${url}`)]);
  for (const [index, url] of urls.entries()) {
    const { messages, input, ...metadata } = bodies[index]!;
    const isResponses = url === responses;
    assertEquals(messages, isResponses ? undefined : turns);
    assertEquals(input, isResponses ? turns : undefined);
    assertEquals(metadata.model, model);
    assertEquals(metadata.stream, true);
    assertEquals(metadata.max_output_tokens, isResponses ? s.cap : undefined);
    assertEquals(metadata.max_completion_tokens, isResponses ? undefined : s.cap);
    assertEquals(
      metadata.reasoning,
      s.omitReasoning
        ? undefined
        : isResponses
          ? { effort: "high", summary: "auto" }
          : { enabled: true, effort: "high" },
    );
    if (index === 0) {
      assertEquals(observations, [
        {
          messages: turns,
          transport: isResponses ? "responses" : "chat-completions",
          requestMetadata: metadata,
        },
      ]);
    }
  }
}

/** Include directories so creating an empty story during preview also fails. */
async function snapshot(root: string) {
  const files: Record<string, string | null> = {};
  for (const entry of await fs.readdir(root, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    files[path] = entry.isDirectory() ? null : await fs.readFile(path, "utf8");
  }
  return files;
}

/** Send authenticated requests through the app, without using the upstream fetch stub. */
async function request(app: Hono, path: string, data: Record<string, unknown>, method = "POST") {
  const res = await app.request(path, {
    method,
    headers: { "X-Passphrase": "test-pass", "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const body = (await res.json()) as Record<string, unknown>;
  assertEquals(res.status, 200, JSON.stringify(body));
  return { body, source: res.headers.get("X-HeartReverie-Prompt-Source") };
}

/** Catch transient files and same-byte rewrites even when the route handles the error. */
async function previewStory(app: Hono, story: string, data: Record<string, unknown>) {
  const writes: string[] = [];
  const original: Partial<typeof fs> = {};
  const mutators = [
    "appendFile",
    "chmod",
    "chown",
    "copyFile",
    "cp",
    "lchmod",
    "lchown",
    "link",
    "lutimes",
    "mkdir",
    "mkdtemp",
    "rename",
    "rm",
    "rmdir",
    "symlink",
    "truncate",
    "unlink",
    "utimes",
    "writeFile",
  ] as const;
  function refuse(name: string): never {
    writes.push(name);
    throw new Error(`Unexpected fs.${name} during preview`);
  }
  const open = fs.open;
  try {
    for (const name of mutators) {
      if (typeof fs[name] !== "function") continue;
      Object.assign(original, { [name]: fs[name] });
      Object.assign(fs, { [name]: async () => refuse(name) });
    }
    fs.open = async (path, flags, mode) => {
      if (typeof flags === "number") {
        const { O_WRONLY, O_RDWR, O_CREAT, O_TRUNC, O_APPEND } = fs.constants;
        if (flags & (O_WRONLY | O_RDWR | O_CREAT | O_TRUNC | O_APPEND)) refuse("open");
      } else if (flags && !["r", "rs", "sr"].includes(flags)) refuse("open");
      return open(path, flags, mode);
    };
    const response = await request(app, `/api/stories/series/${story}/preview-prompt`, data);
    assertEquals(writes, []);
    return response;
  } finally {
    Object.assign(fs, original, { open });
  }
}

/** The WS final frame has no chapter text; check the correlated deltas against the file. */
async function resendWs(app: Hono, message: string) {
  const server = serveHttp((req, env) => app.fetch(req, env), { hostname: "127.0.0.1", port: 0 });
  try {
    const ws = await openWs(server.port);
    try {
      await authenticate(ws);
      const id = "replace-ending";
      ws.send(
        JSON.stringify({ type: "chat:resend", id, series: "series", story: "story", message }),
      );
      let text = "";
      for (;;) {
        const frame = await readMessage(ws);
        assertEquals(frame.id, id);
        if (frame.type === "chat:done") {
          assertEquals(frame.incompleteReason, undefined);
          assertEquals(text, answer);
          return;
        }
        assertEquals(frame.type, "chat:delta");
        text += frame.content;
      }
    } finally {
      ws.close();
      await waitForClose(ws);
    }
  } finally {
    await server.shutdown();
  }
}

/** Each app starts with fresh data at the same root captured by the template engine. */
async function exercise(root: string, mode: LlmApiMode, s: Scenario, model: string) {
  const trace = recorder(mode, s.action);
  // Static imports of the app and its dependencies would bind the renderer to the
  // pre-test PLAYGROUND_DIR. Load them only after installing the synthetic environment.
  const defaults = await import("../../../writer/lib/config.ts");
  assertEquals(defaults.PLAYGROUND_DIR, join(root, "data"));
  const { createApp } = await import("../../../writer/app.ts");
  const { HookDispatcher } = await import("../../../writer/lib/hooks.ts");
  const { PluginManager } = await import("../../../writer/lib/plugin-manager.ts");
  const { createSafePath, verifyPassphrase } = await import("../../../writer/lib/middleware.ts");
  const { createTemplateEngine } = await import("../../../writer/lib/template.ts");
  const { createStoryEngine } = await import("../../../writer/lib/story.ts");
  const config = {
    ...defaults,
    ROOT_DIR: root,
    PLUGINS_DIR: join(root, "plugins"),
    PROMPT_FILE: s.source === "default" ? join(root, "missing.md") : defaults.PROMPT_FILE,
    LLM_API_MODE: mode,
    LLM_MODEL: model,
    LLM_REASONING_OMIT: s.omitReasoning ?? false,
    LLM_MAX_COMPLETION_TOKENS: s.cap ?? null,
    llmDefaults: { ...defaults.llmDefaults, model, maxCompletionTokens: s.cap ?? null },
  };
  const data = config.PLAYGROUND_DIR;
  const safePath = createSafePath(data);
  const hookDispatcher = new HookDispatcher();
  hookDispatcher.register("pre-llm-fetch", async ({ messages, transport, requestMetadata }) => {
    trace.events.push("hook");
    trace.observations.push({ messages, transport, requestMetadata });
  });
  const pluginManager = new PluginManager(config.PLUGINS_DIR, undefined, hookDispatcher, data);
  await pluginManager.init();
  const templateEngine = createTemplateEngine(pluginManager);
  const app = createApp({
    config,
    safePath,
    verifyPassphrase,
    hookDispatcher,
    pluginManager,
    templateEngine,
    ...createStoryEngine(
      pluginManager,
      safePath,
      templateEngine.renderSystemPrompt,
      hookDispatcher,
    ),
  });
  await request(
    app,
    "/api/plugins/markers/settings",
    { enabled: s.enabled ?? true, hint: s.hint ?? true },
    "PUT",
  );

  const firstRound = s.missing || s.blank;
  const target = firstRound ? 1 : s.gap ? 9 : 3;
  const file = `00${target}.md`;
  const story = join(data, "series", "story");
  if (s.blank) {
    await fs.mkdir(story, { recursive: true });
    await fs.writeFile(join(story, "001.md"), "");
  } else if (!s.missing) {
    for (const name of s.last === undefined ? ["story"] : ["story", "prior"]) {
      const dir = join(data, "series", name);
      await fs.mkdir(dir, { recursive: true });
      for (const [path, text] of Object.entries(prior)) await fs.writeFile(join(dir, path), text);
    }
    if (s.last !== undefined) await fs.writeFile(join(story, file), s.last);
  }

  const continuing = s.action === "continue";
  const message = continuing ? "old request" : "new request";
  const input = continuing ? "OLD REQUEST" : "NEW REQUEST";
  const dataIn = { message, template: s.source === "override" ? `override${template}` : undefined };
  const entries = firstRound ? [] : history;
  const prefix = expected(s, target, entries, input);
  const before = await snapshot(root);
  const preview = await previewStory(app, "story", dataIn);
  assertEquals(preview.source, s.source);
  if (s.last === undefined) {
    assertEquals(preview.body.messages, prefix);
  } else {
    // An ordinary preview still includes the last chapter, even ahead of a replacement.
    const fullHistory = s.prefill === "" ? history : [...history, s.prefill ?? "Discarded ending"];
    assertEquals(preview.body.messages, expected(s, target + 1, fullHistory, input));
    const earlier = await previewStory(app, "prior", dataIn);
    assertEquals(earlier.body.messages, s.gap ? expected(s, 3, history, input) : prefix);
  }
  assertEquals(await snapshot(root), before);
  assertEquals(trace.events, []);

  const turns = [...prefix];
  if (s.prefill) turns.push({ role: "assistant", content: s.prefill });
  const persisted = continuing ? s.last + answer : answer;
  if (s.ws) {
    await resendWs(app, message);
  } else {
    const suffix = s.action === "chat" ? "" : `/${s.action}`;
    const { body } = await request(
      app,
      `/api/stories/series/story/chat${suffix}`,
      continuing ? {} : dataIn,
    );
    assertEquals(body.chapter, target);
    assertEquals(body.content, persisted);
    assertEquals(body.incompleteReason, undefined);
  }
  verifyRequests(trace, s, model, turns);
  const files = firstRound ? { [file]: persisted } : { ...prior, [file]: persisted };
  assertEquals(
    (await fs.readdir(story)).filter((name) => name.endsWith(".md")).sort(),
    Object.keys(files).sort(),
  );
  for (const [path, text] of Object.entries(files))
    assertEquals(await fs.readFile(join(story, path), "utf8"), text);
}

const cases: Record<string, Scenario> = {
  "stored prompt": { action: "chat", source: "custom" },
  "disabled plugin": { action: "chat", source: "custom", enabled: false },
  "conditional off": { action: "chat", source: "custom", hint: false },
  "reasoning omitted": { action: "chat", source: "custom", omitReasoning: true },
  "token cap": { action: "chat", source: "custom", cap: 317 },
  "selected default": { action: "chat", source: "default" },
  "matched override": { action: "chat", source: "override" },
  "continue with prefill": {
    action: "continue",
    source: "custom",
    last: `${wrapper}Draft`,
    prefill: "Draft",
  },
  "continue with stripped prefill": {
    action: "continue",
    source: "default",
    last: wrapper,
    prefill: "",
  },
  resend: { action: "resend", source: "custom", last: `${wrapper}Discarded ending` },
  "resend across a gap": {
    action: "resend",
    source: "default",
    gap: true,
    last: `${wrapper}Discarded ending`,
  },
  "WS resend": { action: "resend", source: "custom", ws: true, last: `${wrapper}Discarded ending` },
  "first send": { action: "chat", source: "custom", missing: true },
  "first send with blank chapter": { action: "chat", source: "custom", blank: true },
  "first resend": { action: "resend", source: "custom", missing: true },
};

test("ordered prompts at the provider boundary", async (t) => {
  const root = await makeTempDir({ prefix: "outbound-" });
  const env = {
    PLAYGROUND_DIR: join(root, "data"),
    PLUGIN_DIR: join(root, "plugins"),
    READER_DIR: join(root, "reader"),
    PROMPT_FILE: join(root, "custom.md"),
    LOG_FILE: "",
    LLM_LOG_FILE: "",
    HEARTREVERIE_READER_ONLY: "0",
    PASSPHRASE: "test-pass",
    LLM_API_KEY: "synthetic",
    LLM_API_BASE_URL: base,
    LLM_REASONING_ENABLED: "true",
    LLM_REASONING_EFFORT: "high",
  };
  const saved = Object.keys(env).map((key) => [key, process.env[key]] as const);
  const originalFetch = globalThis.fetch;
  try {
    Object.assign(process.env, env);
    await initLogger({ level: "error" });
    try {
      await writePlugin(root);
      await fs.writeFile(join(root, "system.md"), `default${template}`);
      await fs.writeFile(env.PROMPT_FILE, `custom${template}`);
      let id = 0;
      for (const mode of ["chat-completions", "responses", "auto"] as const) {
        for (const [name, scenario] of Object.entries(cases)) {
          await t.step(`${mode}: ${name}`, async () => {
            try {
              await exercise(root, mode, scenario, `test-model-${++id}`);
            } finally {
              globalThis.fetch = originalFetch;
              await fs.rm(env.PLAYGROUND_DIR, { recursive: true, force: true });
            }
          });
        }
      }
    } finally {
      resetLlmTransportCache();
      _resetLogger();
    }
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await fs.rm(root, { recursive: true, force: true });
  }
});
