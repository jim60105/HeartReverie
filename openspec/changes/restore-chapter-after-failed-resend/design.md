# Design

## Context

- `handleChatResend()` in `writer/routes/ws-chat.ts` called `deleteLastChapter()` and then `handleChatSend()`. The HTTP fallback in `useChatApi.ts` sent `DELETE …/chapters/last` and then `POST …/chat`. Between the two steps, neither held the generation lock.
- `executeChat()` and `executeContinue()` in `writer/lib/chat-shared.ts` build the prompt before they take the lock. `streamLlmAndPersist()` writes the new chapter while the text arrives and runs the hook `post-response` before it returns.
- The external plugin `state` reads its files from the story directory while the prompt is built, and writes them in `post-response`. It has to see the story without the old chapter, on the disk.

What belongs to chapter `N` in a story directory:

| File | Written by | On a resend |
| --- | --- | --- |
| `NNN.md` | core | moved aside |
| `NNN-state.yaml`, `NNN-state-diff.yaml` | plugin `state` | moved aside |
| `current-status.yaml` | plugin `state`, derived from the last state | moved aside |
| `_usage.json` | core, one record for each generation | copied, then the records of `N` are removed |
| `_images/`, `_images/_metadata.json` | plugin `sd-webui-image-gen` | unchanged, as with `deleteLastChapter()` |
| `init-status.yaml`, `_config.json`, `compaction-config.yaml`, `_lore/` | user | unchanged; they belong to the story |

## Goals / Non-Goals

**Goals:** after a resend, the story contains either the complete new chapter or exactly the old files.

**Non-Goals:**

- Resending an earlier chapter, or keeping several versions.
- Images. They were not deleted before either.
- Reporting tokens of a resend that did not complete. The restored `_usage.json` does not contain them.
- `DELETE …/chapters/last`, `deleteLastChapter()` and the rewind route. They stay as they are.
- Atomic writes of `_usage.json` beyond what `usage.ts` does.

## Decisions

**Move the files into `_resend/` inside the story directory.** Everything that lists chapters or reads state then sees the story without them, without a change. Renaming inside one file system is atomic for each file. The alternative, telling the prompt builder to skip the last chapter, does not reach plugins that read the disk, and the new text would still have to go to another file. Writing the new version to another name first would change the file that the polling and the plugins see during a generation.

**The order of the steps carries the crash safety.**

1. Set aside: copy `_usage.json` (complete before it gets its name), move the state files, move `NNN.md` last, then remove the usage records of `N` in place.
2. Generate with the chapter number `N`. The number is fixed, because an empty chapter `N-1` would otherwise be reused.
3. Success: rename `_resend/` to `_resend.discard/`, then delete that. The rename is the only step that makes the new version final.
4. Otherwise restore: when `_resend/` contains the chapter, delete what the story directory holds for `N`, and move the chapter back, over the partial text. Then move the other files back and remove the directory.

At every moment the names say what to do: `_resend.discard/` means delete, `_resend/` means restore. While the chapter is in `_resend/`, the files of `N` in the story directory belong to the new version. Once it is back, the remaining files in `_resend/` are the old ones. Restoring can therefore be interrupted and repeated. The test "an interrupted resend is recovered" stops the process at every single file operation.

**Hold the generation lock from the first move to the last.** The story settings and the template are read before the chapter moves, because they do not depend on it.

**Build every prompt under the lock.** Sending and continuing used to build the prompt first. Such a request could then list the chapters while a resend has chapter `N` set aside, wait until the resend is over, and write its answer to `N`, over the restored or the new chapter. Both now take the lock first, as the plugin actions already do. A second request for the same story is refused a little earlier than before, with the same error.

**Restore before the error leaves `executeChat()`.** The client gets `chat:aborted`, `chat:error` or the HTTP error when the old chapter is back, so a reload shows it. When restoring fails, the error is logged, the files stay in `_resend/`, and the next chance is the next request or the next start.

**Recover at three places.** `writer/server.ts` recovers all stories before it listens, so no lock is needed. `executeChat()` and `executeContinue()` recover the story of the request under the lock. `setAsideLastChapter()` recovers first as well. Without the second place, a new chapter `N` could be written while `_resend/` still waits, and a later restore would overwrite it.

**The start looks at the directories that the story list shows.** It skips hidden and reserved names such as `lost+found`, and follows no symbolic links. A directory that it cannot read is logged and skipped, so it cannot stop the server.

**Skip the recovery at the start in reader-only mode.** Such a server may share the story directory with a writer that is generating. A chat request to a reader-only server still recovers its own story; two processes that generate for one story are not supported in any case.

**Treat an answer without a final mark as cut off.** A proxy can end a response cleanly in the middle of the text. For a new chapter this only leaves a short text, but a resend would then delete the old chapter. `consumeLlmStream()` therefore reports whether and how the provider marked the end: with `[DONE]`, a `finish_reason`, `response.completed` or `response.incomplete`, and `streamLlmAndPersist()` fails with `llm-stream` (502) when a replacement lacks all of them. An answer that ends because of the token limit has a `finish_reason` and counts as complete. Sending and continuing keep their behaviour.

An empty `finish_reason` is no mark, because some providers send it with every chunk. Once the mark of a complete answer has arrived, a stop or a lost connection comes too late, and the new version becomes final.

**An answer that the content filter cuts off does not replace the chapter.** The provider marks its end, but the user did not get the answer. A resend restores the old chapter and reports that the content filter cut the answer off. The mark holds whatever follows it: `[DONE]`, a stop or a lost connection. Sending and continuing keep such an answer, because they replace nothing.

**Corrections to the patches below.** The code contains these changes, which the patches do not contain:

- `readAnswerEnd()` replaces `isFinalFrame()`, and `answerEnd` replaces `sawEnd`. They tell a complete answer from one that the content filter cut off.

- A resend that replaces nothing, because the story has no chapter, needs no final mark. It behaves like a normal message.
- The new chapter file is synced before the old chapter is deleted. Some file systems report a full disk or an exceeded quota only then.
- When an imported story has `2.md` and `002.md`, the resend sets `002.md` aside, because the replacement gets this name.
- A `_resend.discard/` that cannot be deleted does not block messages. A resend fails before it moves anything, because its last step could not succeed.
- `POST …/init` creates `001.md` only if it does not exist (`wx`). It could otherwise empty a chapter 1 that a resend moves back at the same moment.

**Discard the partial text of a resend, for a stop as well as for a break-off.** The user asked for a replacement and did not get one. Keeping the partial text would mean choosing between two versions of `N`. For sending and continuing nothing is replaced, so they keep it.

**One new route, one flag.** `ChatOptions.replaceLastChapter` selects the behaviour. `chat:resend` and `chat:send` share `runChat()`, and `/chat/resend` and `/chat` share `handleChat()`. The texts "No chapters to delete", "Generation in progress for this story" and "Story not found" of `chat:resend` are gone; the reader never showed them.

What the reader shows: the poll reports `N-1` chapters, then the growing chapter `N`, and after a failure the old chapter `N`. The error text stays 「重送失敗」.

Requirements that keep the partial text of a generation (`streaming-cancellation`, `websocket-chat-streaming`, `websocket-connection`, `writer-backend`, `reasoning-think-block`) describe sending and continuing. The deltas say so where a requirement speaks of every generation, and the new requirement in `chapter-editing` takes precedence over the rest. The spec `chat-input` prescribed two requests for the HTTP fallback, and "Chat resend over WebSocket" had four scenarios about the deletion. A changed requirement cannot drop a scenario, so the deltas replace both requirements.

## Risks / Trade-offs

- [A provider never sends a final mark] → Every resend with it fails and keeps the old chapter. Both protocols define a mark, so this would be a fault of the provider.
- [The rename to `_resend.discard/` fails after a complete answer] → The resend fails, the old chapter comes back, and the new text is lost although it was paid for. The story never contains a mixture.
- [Another program changes the story during a resend] → The same risk exists for every generation. The lock covers all routes of the server that change chapters.
- [A chapter is edited or removed while `_resend/` waits after a failed restore] → The next recovery brings the old last chapter back. This needs a failed restore and a failed recovery at the start, which are both in the log as errors.
- [A user looks into the story directory during a resend and sees `_resend/`] → The names are in `AGENTS.md`.
- A process that ends while `usage.ts` writes can leave a hidden temporary file, as with every other write there.

### Human review

A maintainer reads these texts. They follow the skills `writing-style-guideline` and `chinese-content-writing-guideline`:

- In `docs/author/writer-ui.md`: the description of 「重送」.
- In `docs/reference/api.md`: the row of the new route.

### Patch: tests

````diff
diff --git a/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts b/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts
index 7cabe38..452d72a 100644
--- a/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts
+++ b/reader-src/src/composables/__tests__/useChatApi-coverage.test.ts
@@ -151,20 +151,12 @@ describe("useChatApi additional coverage", () => {
   });
 
   it("resendMessage HTTP handles post failure and json fallback load", async () => {
-    const fetchMock = vi
-      .fn()
-      .mockResolvedValueOnce({
-        ok: true,
-        status: 200,
-        json: () => Promise.resolve({}),
-        headers: new Headers(),
-      })
-      .mockResolvedValueOnce({
-        ok: false,
-        status: 500,
-        json: () => Promise.resolve({}),
-        headers: new Headers(),
-      });
+    const fetchMock = vi.fn().mockResolvedValueOnce({
+      ok: false,
+      status: 500,
+      json: () => Promise.resolve({}),
+      headers: new Headers(),
+    });
     vi.stubGlobal("fetch", fetchMock);
 
     const api = await getApi();
@@ -172,19 +164,12 @@ describe("useChatApi additional coverage", () => {
     expect(api.errorMessage.value).toBe("重送失敗");
 
     fetchMock.mockReset();
-    fetchMock
-      .mockResolvedValueOnce({
-        ok: true,
-        status: 200,
-        json: () => Promise.resolve({}),
-        headers: new Headers(),
-      })
-      .mockResolvedValueOnce({
-        ok: true,
-        status: 200,
-        json: () => Promise.reject(new Error("bad json")),
-        headers: new Headers(),
-      });
+    fetchMock.mockResolvedValueOnce({
+      ok: true,
+      status: 200,
+      json: () => Promise.reject(new Error("bad json")),
+      headers: new Headers(),
+    });
 
     expect(await api.resendMessage("s", "t", "m")).toBe(true);
     expect(usageLoad).toHaveBeenCalledWith("s", "t");
diff --git a/reader-src/src/composables/__tests__/useChatApi.test.ts b/reader-src/src/composables/__tests__/useChatApi.test.ts
index 6386437..6ac0565 100644
--- a/reader-src/src/composables/__tests__/useChatApi.test.ts
+++ b/reader-src/src/composables/__tests__/useChatApi.test.ts
@@ -127,45 +127,15 @@ describe("useChatApi", () => {
     expect(api.isLoading.value).toBe(false);
   });
 
-  it("resendMessage calls DELETE then POST", async () => {
-    const fetchMock = vi
-      .fn()
-      .mockResolvedValueOnce({
-        ok: true,
-        status: 200,
-        json: () => Promise.resolve({}),
-        headers: new Headers(),
-      })
-      .mockResolvedValueOnce({
-        ok: true,
-        status: 200,
-        json: () => Promise.resolve({}),
-        headers: new Headers(),
-      })
-      .mockResolvedValue({
-        ok: true,
-        status: 200,
-        json: () =>
-          Promise.resolve({
-            records: [],
-            totals: { promptTokens: 0, completionTokens: 0, totalTokens: 0, count: 0 },
-          }),
-        headers: new Headers(),
-      });
-    vi.stubGlobal("fetch", fetchMock);
-
+  it("resendMessage sends one request, which replaces the last chapter", async () => {
+    mockFetch({ usage: { chapter: 1 } }, 200);
     const api = await getChatApi();
-    const result = await api.resendMessage("s", "t", "msg");
-    expect(result).toBe(true);
-    expect(fetchMock.mock.calls[0]![1]).toHaveProperty("method", "DELETE");
-    expect(fetchMock.mock.calls[1]![1]).toHaveProperty("method", "POST");
-  });
-
-  it("resendMessage returns false when delete fails", async () => {
-    mockFetch({}, 500);
-    const api = await getChatApi();
-    const result = await api.resendMessage("s", "t", "msg");
-    expect(result).toBe(false);
+    expect(await api.resendMessage("s", "t", "msg")).toBe(true);
+    const { calls } = vi.mocked(fetch).mock;
+    expect(calls.map(([url, init]) => [init?.method, url])).toEqual([
+      ["POST", "/api/stories/s/t/chat/resend"],
+    ]);
+    expect(JSON.parse(String(calls[0]![1]!.body))).toEqual({ message: "msg" });
   });
 
   it("sendMessage does not include template in body", async () => {
diff --git a/tests/writer/lib/chat_resend_test.ts b/tests/writer/lib/chat_resend_test.ts
new file mode 100644
index 0000000..a64edd0
--- /dev/null
+++ b/tests/writer/lib/chat_resend_test.ts
@@ -0,0 +1,393 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+//
+// This program is free software: you can redistribute it and/or modify
+// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
+// the Free Software Foundation, either version 3 of the License, or
+// (at your option) any later version.
+//
+// This program is distributed in the hope that it will be useful,
+// but WITHOUT ANY WARRANTY; without even the implied warranty of
+// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
+// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
+//
+// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
+// along with this program.  If not, see <https://www.gnu.org/licenses/>.
+
+import fs from "node:fs/promises";
+import { join } from "node:path";
+import { assert, assertEquals, assertNotEquals, assertRejects } from "@std/assert";
+import { makeTempDir, test } from "../../_support/harness.ts";
+import {
+  discardSetAside,
+  recoverAllSetAside,
+  recoverSetAside,
+  SET_ASIDE_DIR,
+  setAsideLastChapter,
+} from "../../../writer/lib/chapter-set-aside.ts";
+import { ChatError, executeChat, executeContinue } from "../../../writer/lib/chat-shared.ts";
+import {
+  clearGenerationActive,
+  tryMarkGenerationActive,
+} from "../../../writer/lib/generation-registry.ts";
+import { HookDispatcher } from "../../../writer/lib/hooks.ts";
+import { createSafePath } from "../../../writer/lib/middleware.ts";
+import type { AppConfig, BuildPromptResult } from "../../../writer/types.ts";
+
+type Files = Record<string, string>;
+
+const usage = (chapter: number) => ({
+  chapter,
+  promptTokens: 1,
+  completionTokens: 1,
+  totalTokens: 2,
+  model: "m",
+  timestamp: "2026-01-01T00:00:00.000Z",
+});
+
+const STORY: Files = {
+  "001.md": "one",
+  "001-state.yaml": "state one",
+  "002.md": "old two",
+  "002-state.yaml": "old state",
+  "002-state-diff.yaml": "old diff",
+  "current-status.yaml": "old status",
+  "init-status.yaml": "init",
+  "_usage.json": `${JSON.stringify([usage(1), usage(2)])}\n`,
+};
+
+/** The story after the last chapter has been set aside. */
+const WITHOUT_LAST = ["001-state.yaml", "001.md", "_resend", "_usage.json", "init-status.yaml"];
+
+async function createStory(files: Files) {
+  const playground = await makeTempDir({ prefix: "resend-" });
+  const storyDir = join(playground, "s", "n");
+  await fs.mkdir(storyDir, { recursive: true });
+  await write(storyDir, files);
+  return { playground, storyDir };
+}
+
+async function write(dir: string, files: Files): Promise<void> {
+  for (const [name, content] of Object.entries(files)) {
+    await fs.writeFile(join(dir, name), content);
+  }
+}
+
+/**
+ * Every file of the story with its content; a directory shows up with the content `null`. A write
+ * of the usage records that was cut off leaves a hidden temporary file, which nothing reads.
+ */
+async function read(dir: string): Promise<Record<string, string | null>> {
+  const result: Record<string, string | null> = {};
+  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
+    if (entry.name.startsWith(".")) continue;
+    result[entry.name] = entry.isDirectory()
+      ? null
+      : await fs.readFile(join(dir, entry.name), "utf8");
+  }
+  return result;
+}
+
+const sse = (content: string) =>
+  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
+const DONE = "data: [DONE]\n\n";
+
+interface Resend {
+  playground: string;
+  storyDir: string;
+  /** Answer of the provider. */
+  respond?: (signal: AbortSignal | undefined) => Response;
+  ventoError?: BuildPromptResult["ventoError"];
+  onDelta?: (content: string) => void;
+  signal?: AbortSignal;
+  replaceLastChapter?: boolean;
+  hooks?: HookDispatcher;
+  /** Runs while the prompt is built. */
+  onPrompt?: () => Promise<void>;
+}
+
+/** Runs `executeChat` and returns its result with the files that the prompt builder saw. */
+async function resend(options: Resend) {
+  const { playground, storyDir, respond = () => new Response(sse("new") + DONE) } = options;
+  let seen: string[] = [];
+  const originalFetch = globalThis.fetch;
+  globalThis.fetch = (async (_url: unknown, init?: RequestInit) =>
+    respond(init?.signal ?? undefined)) as typeof fetch;
+  try {
+    const result = await executeChat({
+      series: "s",
+      name: "n",
+      message: "hi",
+      template: "t",
+      config: {
+        ROOT_DIR: "/nonexistent",
+        PLAYGROUND_DIR: playground,
+        LLM_API_BASE_URL: "https://example.test",
+        LLM_API_MODE: "chat-completions",
+        llmDefaults: { model: "m" },
+      } as unknown as AppConfig,
+      safePath: createSafePath(playground),
+      hookDispatcher: options.hooks ?? new HookDispatcher(),
+      buildPromptFromStory: async () => {
+        await options.onPrompt?.();
+        seen = (await fs.readdir(storyDir)).sort();
+        return {
+          messages: [{ role: "user", content: "p" }],
+          ventoError: options.ventoError ?? null,
+          chapterFiles: [],
+          chapters: [],
+        } as unknown as BuildPromptResult;
+      },
+      onDelta: options.onDelta,
+      signal: options.signal,
+      replaceLastChapter: options.replaceLastChapter ?? true,
+    });
+    return { result, seen };
+  } finally {
+    globalThis.fetch = originalFetch;
+  }
+}
+
+/** A stream that sends `first` and then waits for the request to be aborted. */
+function openEnded(first: string, signal: AbortSignal | undefined): Response {
+  return new Response(
+    new ReadableStream<Uint8Array>({
+      start(controller) {
+        controller.enqueue(new TextEncoder().encode(first));
+        signal?.addEventListener("abort", () => controller.error(signal.reason));
+      },
+    }),
+  );
+}
+
+test("a resend replaces the last chapter when it completes", async (t) => {
+  await t.step("the prompt sees the story without the chapter", async () => {
+    const story = await createStory(STORY);
+    const { result, seen } = await resend(story);
+    assertEquals(seen, WITHOUT_LAST);
+    assertEquals(result.chapter, 2);
+    const after = await read(story.storyDir);
+    assertEquals(Object.keys(after).sort(), [
+      "001-state.yaml",
+      "001.md",
+      "002.md",
+      "_usage.json",
+      "init-status.yaml",
+    ]);
+    assertEquals(after["001.md"], "one");
+    assert(after["002.md"]!.includes("new") && !after["002.md"]!.includes("old"));
+    assertEquals(JSON.parse(after["_usage.json"]!), [usage(1)]);
+  });
+
+  await t.step("a story without chapters gets its first one", async () => {
+    const story = await createStory({});
+    assertEquals((await resend(story)).result.chapter, 1);
+    assertEquals(Object.keys(await read(story.storyDir)), ["001.md"]);
+  });
+});
+
+test("a resend that does not complete leaves the story as it was", async (t) => {
+  const cases: Record<string, (abort: AbortController) => Partial<Resend>> = {
+    "the provider refuses the request": () => ({
+      respond: () => new Response("no", { status: 500 }),
+    }),
+    "the template fails": () => ({
+      ventoError: { type: "vento-error" } as unknown as BuildPromptResult["ventoError"],
+    }),
+    "the answer breaks off after some text": () => ({
+      respond: () =>
+        new Response(`${sse("partial")}data: {"error":{"message":"overloaded"}}\n\n${DONE}`),
+    }),
+    "the answer ends without a mark of its end": () => ({
+      respond: () => new Response(sse("partial")),
+    }),
+    "the answer is empty": () => ({ respond: () => new Response(DONE) }),
+    "the user aborts after some text": (abort) => ({
+      respond: (signal) => openEnded(sse("partial"), signal),
+      onDelta: () => abort.abort(),
+      signal: abort.signal,
+    }),
+  };
+  for (const [reason, options] of Object.entries(cases)) {
+    await t.step(reason, async () => {
+      const story = await createStory(STORY);
+      await assertRejects(() => resend({ ...story, ...options(new AbortController()) }));
+      assertEquals(await read(story.storyDir), STORY);
+      // The lock is free again.
+      assertEquals((await resend(story)).result.chapter, 2);
+    });
+  }
+
+  await t.step("a stop after the answer is complete comes too late", async () => {
+    const story = await createStory(STORY);
+    const abort = new AbortController();
+    const hooks = new HookDispatcher();
+    hooks.register("post-response", async () => abort.abort());
+    assertEquals((await resend({ ...story, hooks, signal: abort.signal })).result.chapter, 2);
+    assert(!(await read(story.storyDir))["002.md"]!.includes("old"));
+  });
+
+  await t.step("another request builds its prompt", async () => {
+    const story = await createStory(STORY);
+    let refused: unknown;
+    const { result } = await resend({
+      ...story,
+      replaceLastChapter: false,
+      onPrompt: async () => {
+        refused = await assertRejects(() => resend(story), ChatError);
+      },
+    });
+    assertEquals((refused as ChatError).code, "concurrent");
+    assertEquals(result.chapter, 1); // The prompt builder of this test reports no chapters.
+  });
+
+  await t.step("another generation is running", async () => {
+    const story = await createStory(STORY);
+    assert(tryMarkGenerationActive("s", "n"));
+    try {
+      const err = await assertRejects(() => resend(story), ChatError);
+      assertEquals(err.code, "concurrent");
+    } finally {
+      clearGenerationActive("s", "n");
+    }
+    assertEquals(await read(story.storyDir), STORY);
+  });
+});
+
+test("an interrupted resend is recovered", async (t) => {
+  const replacement: Files = {
+    "002.md": "partial",
+    "002-state.yaml": "new state",
+    "002-state-diff.yaml": "new diff",
+    "current-status.yaml": "new status",
+    "_usage.json": JSON.stringify([usage(1), { ...usage(2), model: "new" }]),
+  };
+  const stories: Record<string, Files> = {
+    "with all companion files": STORY,
+    "with a chapter only": { "001.md": "one", "002.md": "old two" },
+    "with an unpadded chapter name": { "1.md": "one", "2.md": "old two" },
+  };
+
+  /** Lets every change of the file system fail from the `n`-th on, as if the process were gone. */
+  async function dyingAt(n: number, run: () => Promise<unknown>): Promise<boolean> {
+    let calls = 0;
+    const originals = { rename: fs.rename, rm: fs.rm, mkdir: fs.mkdir, copyFile: fs.copyFile };
+    const names = Object.keys(originals) as (keyof typeof originals)[];
+    for (const name of names) {
+      const original = originals[name] as (...args: unknown[]) => Promise<unknown>;
+      Object.assign(fs, {
+        [name]: async (...args: unknown[]) => {
+          if (++calls > n) throw new Error("the process is gone");
+          return await original.apply(fs, args);
+        },
+      });
+    }
+    try {
+      await run();
+    } catch {
+      // Expected as long as `n` is smaller than the number of steps.
+    } finally {
+      Object.assign(fs, originals);
+    }
+    return calls > n;
+  }
+
+  for (const [kind, files] of Object.entries(stories)) {
+    await t.step(`at any point before the replacement is final, ${kind}`, async () => {
+      let interrupted = true;
+      let n = 0;
+      for (; interrupted; n++) {
+        const { playground, storyDir } = await createStory(files);
+        interrupted = await dyingAt(n, async () => {
+          await setAsideLastChapter(storyDir);
+          await write(storyDir, replacement);
+          await recoverSetAside(storyDir);
+        });
+        await recoverAllSetAside(playground);
+        const after = await read(storyDir);
+        // Without a usage file nothing is known about the old chapter.
+        if (!("_usage.json" in files) && "_usage.json" in after) {
+          assertEquals(JSON.parse(after["_usage.json"]!), [usage(1)]);
+          delete after["_usage.json"];
+        }
+        assertEquals(after, files, `interrupted at step ${n}`);
+      }
+      assert(n > 5);
+    });
+  }
+
+  await t.step("a final replacement stays", async () => {
+    let interrupted = true;
+    for (let n = 1; interrupted; n++) {
+      const { playground, storyDir } = await createStory(STORY);
+      await setAsideLastChapter(storyDir);
+      await write(storyDir, replacement);
+      interrupted = await dyingAt(n, () => discardSetAside(storyDir));
+      await recoverAllSetAside(playground);
+      const after = await read(storyDir);
+      assertEquals(after, { ...STORY, ...replacement });
+    }
+  });
+
+  await t.step("a story that cannot be recovered does not stop the others", async () => {
+    const { playground, storyDir } = await createStory(STORY);
+    const broken = join(playground, "a", "broken");
+    await fs.mkdir(join(broken, SET_ASIDE_DIR, "001.md"), { recursive: true });
+    await fs.writeFile(join(broken, SET_ASIDE_DIR, "002.md"), "x");
+    await fs.mkdir(join(broken, "002.md", "in-the-way"), { recursive: true });
+    await setAsideLastChapter(storyDir);
+    await recoverAllSetAside(playground);
+    assertEquals(await read(storyDir), STORY);
+  });
+
+  await t.step("a directory that cannot be read does not stop the others", async () => {
+    const { playground, storyDir } = await createStory(STORY);
+    for (const name of ["lost+found", "private"]) await fs.mkdir(join(playground, name));
+    await setAsideLastChapter(storyDir);
+    const listed: string[] = [];
+    const original = fs.readdir as (...args: unknown[]) => Promise<unknown>;
+    Object.assign(fs, {
+      readdir: async (...args: unknown[]) => {
+        listed.push(String(args[0]));
+        if (/lost\+found|private/.test(String(args[0]))) {
+          throw Object.assign(new Error("denied"), { code: "EACCES" });
+        }
+        return await original.apply(fs, args);
+      },
+    });
+    try {
+      await recoverAllSetAside(playground);
+    } finally {
+      Object.assign(fs, { readdir: original });
+    }
+    assertEquals(await read(storyDir), STORY);
+    assert(listed.includes(join(playground, "private")));
+    assert(!listed.includes(join(playground, "lost+found")));
+  });
+
+  await t.step("the next message or continue request recovers it first", async () => {
+    const story = await createStory(STORY);
+    await setAsideLastChapter(story.storyDir);
+    const { seen } = await resend({ ...story, replaceLastChapter: false });
+    assertEquals(seen, Object.keys(STORY).sort());
+
+    const other = await createStory(STORY);
+    await setAsideLastChapter(other.storyDir);
+    assertNotEquals(await read(other.storyDir), STORY);
+    let content = "";
+    await assertRejects(() =>
+      executeContinue({
+        series: "s",
+        name: "n",
+        template: "t",
+        config: { llmDefaults: { model: "m" } } as unknown as AppConfig,
+        safePath: createSafePath(other.playground),
+        hookDispatcher: new HookDispatcher(),
+        buildContinuePromptFromStory: async () => {
+          content = await fs.readFile(join(other.storyDir, "002.md"), "utf8");
+          throw new Error("enough");
+        },
+      }),
+    );
+    assertEquals(content, "old two");
+  });
+});
diff --git a/tests/writer/routes/chat_test.ts b/tests/writer/routes/chat_test.ts
index fd3908c..e3d5d18 100644
--- a/tests/writer/routes/chat_test.ts
+++ b/tests/writer/routes/chat_test.ts
@@ -699,6 +699,33 @@ test({
       }
     });
 
+    await t.step("POST /chat/resend replaces the last chapter only on success", async () => {
+      const tmpDir = await makeTempDir({ prefix: "chat-resend-" });
+      process.env.PASSPHRASE = "test-pass";
+      try {
+        const storyDir = join(tmpDir, "s1", "n1");
+        await fs.mkdir(storyDir, { recursive: true });
+        for (const file of ["001.md", "002.md"]) await fs.writeFile(join(storyDir, file), "old");
+        const app = createApp(makeDeps({ _tmpDir: tmpDir }));
+        const resend = (message: string) =>
+          makeRequest(app, "POST", "/api/stories/s1/n1/chat/resend", { message });
+
+        assertEquals((await resend(" ")).status, 400);
+        mockLLMFetch(["data: [DONE]\n\n"]);
+        assertEquals((await resend("Hello")).status, 502);
+        assertEquals((await fs.readdir(storyDir)).sort(), ["001.md", "002.md"]);
+        assertEquals(await fs.readFile(join(storyDir, "002.md"), "utf8"), "old");
+
+        mockLLMFetch(['data: {"choices":[{"delta":{"content":"new"}}]}\n\n', "data: [DONE]\n\n"]);
+        const res = await resend("Hello");
+        assertEquals([res.status, res.body.chapter], [200, 2]);
+        assertMatch(await fs.readFile(join(storyDir, "002.md"), "utf8"), /new/);
+      } finally {
+        globalThis.fetch = originalFetch;
+        await fs.rm(tmpDir, { recursive: true });
+      }
+    });
+
     await t.step("no chapter file created on ventoError", async () => {
       const tmpDir = await makeTempDir({ prefix: "chat-nofile-" });
       process.env.PASSPHRASE = "test-pass";
diff --git a/tests/writer/routes/ws_test.ts b/tests/writer/routes/ws_test.ts
index f0bf564..06eeecc 100644
--- a/tests/writer/routes/ws_test.ts
+++ b/tests/writer/routes/ws_test.ts
@@ -19,7 +19,6 @@ import { join } from "node:path";
 import process from "node:process";
 import { assertEquals, assertExists } from "@std/assert";
 import type { WSContext, WSEvents } from "@hono/hono/ws";
-import { stub } from "@std/testing/mock";
 import { makeTempDir, test } from "../../_support/harness.ts";
 import {
   authenticate,
@@ -382,58 +381,6 @@ test({
         await waitForClose(ws);
       });
 
-      await t.step("chat:resend: empty story dir returns no-chapters error", async () => {
-        const ws = await openWs(port);
-        await authenticate(ws);
-
-        await fs.mkdir(join(tmpDir, "resend-s", "resend-n"), { recursive: true });
-        ws.send(
-          JSON.stringify({
-            type: "chat:resend",
-            id: "req-4",
-            series: "resend-s",
-            story: "resend-n",
-            message: "hello",
-          }),
-        );
-        const msg = await readMessage(ws, 3000);
-        assertEquals(msg.type, "chat:error");
-        assertEquals(msg.id, "req-4");
-        assertEquals(msg.detail, "No chapters to delete");
-        ws.close();
-        await waitForClose(ws);
-      });
-
-      await t.step("chat:resend: chapter vanishing before removal is story-not-found", async () => {
-        const ws = await openWs(port);
-        await authenticate(ws);
-        const dir = join(tmpDir, "resend-s", "vanish");
-        await fs.mkdir(dir, { recursive: true });
-        await fs.writeFile(join(dir, "001.md"), "short-lived");
-        const realRm = fs.rm;
-        const rmStub = stub(fs, "rm", async (path, options) => {
-          if (String(path).endsWith("001.md")) await realRm(path);
-          return await realRm(path, options);
-        });
-        try {
-          ws.send(
-            JSON.stringify({
-              type: "chat:resend",
-              id: "req-vanish",
-              series: "resend-s",
-              story: "vanish",
-              message: "hello",
-            }),
-          );
-          const msg = await readMessage(ws, 3000);
-          assertEquals([msg.type, msg.detail], ["chat:error", "Story not found"]);
-        } finally {
-          rmStub.restore();
-          ws.close();
-          await waitForClose(ws);
-        }
-      });
-
       await t.step("chat:resend: invalid params returns error", async () => {
         const ws = await openWs(port);
         await authenticate(ws);
@@ -488,43 +435,27 @@ test({
         await waitForClose(ws);
       });
 
-      await t.step("chat:resend: deletes last chapter state artifacts before send", async () => {
+      await t.step("chat:resend: a failed request keeps the last chapter", async () => {
         const ws = await openWs(port);
         await authenticate(ws);
 
-        const storyDir = join(tmpDir, "resend-cleanup", "story");
+        const storyDir = join(tmpDir, "resend-failed", "story");
         await fs.mkdir(storyDir, { recursive: true });
-        await fs.writeFile(join(storyDir, "001.md"), "Chapter 1");
-        await fs.writeFile(join(storyDir, "002.md"), "Chapter 2");
-        await fs.writeFile(join(storyDir, "001-state.yaml"), "state: keep");
-        await fs.writeFile(join(storyDir, "002-state.yaml"), "state: remove");
-        await fs.writeFile(join(storyDir, "002-state-diff.yaml"), "diff: remove");
-        await fs.writeFile(join(storyDir, "current-status.yaml"), "status: remove");
+        const files = ["001.md", "002-state.yaml", "002.md", "current-status.yaml"];
+        for (const file of files) await fs.writeFile(join(storyDir, file), file);
 
         ws.send(
           JSON.stringify({
             type: "chat:resend",
-            id: "req-5-cleanup",
-            series: "resend-cleanup",
+            id: "req-5-failed",
+            series: "resend-failed",
             story: "story",
             message: "retry",
           }),
         );
         const msg = await readMessage(ws, 5000);
-        assertEquals(msg.type, "chat:error");
-        assertEquals(msg.id, "req-5-cleanup");
-
-        const entries: string[] = [];
-        for (const entry of await fs.readdir(storyDir, { withFileTypes: true })) {
-          entries.push(entry.name);
-        }
-        entries.sort();
-        assertEquals(entries.includes("001.md"), true);
-        assertEquals(entries.includes("001-state.yaml"), true);
-        assertEquals(entries.includes("002.md"), false);
-        assertEquals(entries.includes("002-state.yaml"), false);
-        assertEquals(entries.includes("002-state-diff.yaml"), false);
-        assertEquals(entries.includes("current-status.yaml"), false);
+        assertEquals([msg.type, msg.id], ["chat:error", "req-5-failed"]);
+        assertEquals((await fs.readdir(storyDir)).sort(), files);
 
         ws.close();
         await waitForClose(ws);
````

### Patch: code

````diff
diff --git a/reader-src/src/composables/useChatApi.ts b/reader-src/src/composables/useChatApi.ts
index 0e23bee..e1dfd8c 100644
--- a/reader-src/src/composables/useChatApi.ts
+++ b/reader-src/src/composables/useChatApi.ts
@@ -444,23 +444,10 @@ async function resendMessage(series: string, story: string, message: string): Pr
   httpAbortController = new AbortController();
 
   try {
-    // Delete last chapter
-    const delRes = await apiFetch(
-      `/api/stories/${encodeURIComponent(series)}/${encodeURIComponent(story)}/chapters/last`,
-      { method: "DELETE", signal: httpAbortController.signal, throwOnError: false },
-    );
-
-    if (!delRes.ok && delRes.status !== 404) {
-      errorMessage.value = "重送失敗";
-      dispatchNotification("chat:error", {});
-      return false;
-    }
-
-    // Re-send the message
     const body: Record<string, string> = { message: outgoingMessage };
 
     const res = await apiFetch(
-      `/api/stories/${encodeURIComponent(series)}/${encodeURIComponent(story)}/chat`,
+      `/api/stories/${encodeURIComponent(series)}/${encodeURIComponent(story)}/chat/resend`,
       {
         method: "POST",
         headers: { "Content-Type": "application/json" },
diff --git a/reader-src/src/types/index.ts b/reader-src/src/types/index.ts
index 5417ff5..d1be66f 100644
--- a/reader-src/src/types/index.ts
+++ b/reader-src/src/types/index.ts
@@ -699,7 +699,7 @@ export interface WsChatSendMessage {
   message: string;
 }
 
-/** Client-to-server: resend (delete last chapter + re-send). */
+/** Client-to-server: resend (the answer replaces the last chapter). */
 export interface WsChatResendMessage {
   type: "chat:resend";
   id: string;
diff --git a/writer/app.ts b/writer/app.ts
index 9237e90..ed83519 100644
--- a/writer/app.ts
+++ b/writer/app.ts
@@ -142,6 +142,7 @@ export function createApp(deps: AppDeps): Hono {
   app.use("/api/*", rateLimiter({ windowMs: 60_000, limit: 300 }));
   app.use("/api/auth/verify", rateLimiter({ windowMs: 60_000, limit: 30 }));
   app.use("/api/stories/:series/:name/chat", rateLimiter({ windowMs: 60_000, limit: 30 }));
+  app.use("/api/stories/:series/:name/chat/resend", rateLimiter({ windowMs: 60_000, limit: 30 }));
   app.use("/api/stories/:series/:name/chat/continue", rateLimiter({ windowMs: 60_000, limit: 30 }));
   app.use("/api/plugins/:pluginName/run-prompt", rateLimiter({ windowMs: 60_000, limit: 30 }));
   app.use(
diff --git a/writer/lib/chapter-set-aside.ts b/writer/lib/chapter-set-aside.ts
new file mode 100644
index 0000000..c9234ce
--- /dev/null
+++ b/writer/lib/chapter-set-aside.ts
@@ -0,0 +1,196 @@
+// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
+//
+// This program is free software: you can redistribute it and/or modify
+// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
+// the Free Software Foundation, either version 3 of the License, or
+// (at your option) any later version.
+//
+// This program is distributed in the hope that it will be useful,
+// but WITHOUT ANY WARRANTY; without even the implied warranty of
+// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
+// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
+//
+// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
+// along with this program.  If not, see <https://www.gnu.org/licenses/>.
+
+/**
+ * Keeps the last chapter of a story while a resend generates its replacement.
+ *
+ * Prompt building, plugins and the chapter list have to see the story without the old chapter, so
+ * the chapter and its companion files move into the directory `_resend/` of the story. A resend
+ * that succeeds discards the directory, any other outcome moves the files back.
+ *
+ * Crash safety rests on three rules:
+ *  - The chapter file moves in last and moves back before the other files. While it is in
+ *    `_resend/`, everything that the story directory holds for this chapter number belongs to
+ *    the unfinished replacement.
+ *  - `_resend/` always means "restore". Renaming it to `_resend.discard/` is the one step that
+ *    makes the replacement final, and that name always means "delete".
+ *  - {@link recoverSetAside} can run any number of times and continues where it was interrupted.
+ *
+ * The caller holds the generation lock of the story.
+ */
+
+import fs from "node:fs/promises";
+import type { Dirent } from "node:fs";
+import { join } from "node:path";
+import { errorMessage, isNotFound } from "./errors.ts";
+import { createLogger } from "./logger.ts";
+import { isReservedDirectoryName } from "./middleware.ts";
+import { ensureSharedFileMode } from "./shared-file-mode.ts";
+import { listChapterFiles } from "./story-chapter-io.ts";
+import { pruneUsage, USAGE_FILENAME } from "./usage.ts";
+
+const log = createLogger("file");
+
+/** Holds the files of the old chapter while its replacement is generated. */
+export const SET_ASIDE_DIR = "_resend";
+/** The same directory after the replacement has become final. */
+export const DISCARD_DIR = "_resend.discard";
+
+const CURRENT_STATUS = "current-status.yaml";
+
+/** The files that belong to a chapter besides its own file and the usage records. */
+function companionFiles(chapterNumber: number): string[] {
+  const padded = String(chapterNumber).padStart(3, "0");
+  return [`${padded}-state.yaml`, `${padded}-state-diff.yaml`, CURRENT_STATUS];
+}
+
+async function moveIfPresent(from: string, to: string): Promise<void> {
+  try {
+    await fs.rename(from, to);
+  } catch (err: unknown) {
+    if (!isNotFound(err)) throw err;
+  }
+}
+
+/** Whether the chapter of a resend still waits in this story. */
+async function hasSetAside(storyDir: string): Promise<boolean> {
+  try {
+    return (await fs.stat(join(storyDir, SET_ASIDE_DIR))).isDirectory();
+  } catch (err: unknown) {
+    if (isNotFound(err)) return false;
+    throw err;
+  }
+}
+
+/**
+ * Move the last chapter out of the story.
+ *
+ * @returns Its number, or `null` when the story has no chapter.
+ */
+export async function setAsideLastChapter(storyDir: string): Promise<number | null> {
+  await recoverSetAside(storyDir);
+  const chapterFile = (await listChapterFiles(storyDir)).at(-1);
+  if (chapterFile === undefined) return null;
+  const chapterNumber = parseInt(chapterFile, 10);
+  const asideDir = join(storyDir, SET_ASIDE_DIR);
+
+  await fs.mkdir(asideDir, { mode: 0o775 });
+  // The usage records stay in place for the prompt; only a copy moves. The copy gets its name
+  // when it is complete.
+  const usageCopy = join(asideDir, USAGE_FILENAME);
+  try {
+    await fs.copyFile(join(storyDir, USAGE_FILENAME), `${usageCopy}.tmp`);
+    await ensureSharedFileMode(`${usageCopy}.tmp`);
+    await fs.rename(`${usageCopy}.tmp`, usageCopy);
+  } catch (err: unknown) {
+    if (!isNotFound(err)) throw err;
+  }
+  for (const file of companionFiles(chapterNumber)) {
+    await moveIfPresent(join(storyDir, file), join(asideDir, file));
+  }
+  await fs.rename(join(storyDir, chapterFile), join(asideDir, chapterFile));
+  await pruneUsage(storyDir, chapterNumber - 1);
+  log.info("Chapter set aside for resend", {
+    op: "rename",
+    path: join(storyDir, chapterFile),
+    chapter: chapterNumber,
+  });
+  return chapterNumber;
+}
+
+/** Make the replacement final: the old chapter is gone after this. */
+export async function discardSetAside(storyDir: string): Promise<void> {
+  const discardDir = join(storyDir, DISCARD_DIR);
+  await fs.rename(join(storyDir, SET_ASIDE_DIR), discardDir);
+  log.info("Replaced chapter deleted", { op: "delete", path: discardDir });
+  try {
+    await fs.rm(discardDir, { recursive: true, force: true });
+  } catch (err: unknown) {
+    // The replacement is final already; the next recovery deletes the directory.
+    log.warn("Failed to delete the replaced chapter", {
+      op: "delete",
+      path: discardDir,
+      error: errorMessage(err),
+    });
+  }
+}
+
+/** Finish what an earlier resend left behind. A story without leftovers stays as it is. */
+export async function recoverSetAside(storyDir: string): Promise<void> {
+  await fs.rm(join(storyDir, DISCARD_DIR), { recursive: true, force: true });
+  if (!(await hasSetAside(storyDir))) return;
+  const asideDir = join(storyDir, SET_ASIDE_DIR);
+
+  const chapterFile = (await listChapterFiles(asideDir)).at(-1);
+  if (chapterFile !== undefined) {
+    const chapterNumber = parseInt(chapterFile, 10);
+    // Whatever the story holds for this number belongs to the unfinished replacement.
+    for (const file of companionFiles(chapterNumber)) {
+      await fs.rm(join(storyDir, file), { force: true });
+    }
+    await pruneUsage(storyDir, chapterNumber - 1);
+    const replacement = `${String(chapterNumber).padStart(3, "0")}.md`;
+    if (replacement !== chapterFile) await fs.rm(join(storyDir, replacement), { force: true });
+    await fs.rename(join(asideDir, chapterFile), join(storyDir, chapterFile));
+    log.info("Chapter restored after resend", {
+      op: "rename",
+      path: join(storyDir, chapterFile),
+      chapter: chapterNumber,
+    });
+  }
+  const movedBack = /^(?:\d+-state(?:-diff)?|current-status)\.yaml$/;
+  for (const file of await fs.readdir(asideDir)) {
+    if (file === USAGE_FILENAME || movedBack.test(file)) {
+      await fs.rename(join(asideDir, file), join(storyDir, file));
+    }
+  }
+  await fs.rm(asideDir, { recursive: true, force: true });
+}
+
+/** The directories that the story list shows too. One that cannot be read counts as empty. */
+async function subdirectories(dir: string): Promise<string[]> {
+  let entries: Dirent[];
+  try {
+    entries = await fs.readdir(dir, { withFileTypes: true });
+  } catch (err: unknown) {
+    if (!isNotFound(err)) {
+      log.warn("Cannot look for interrupted resends", { path: dir, error: errorMessage(err) });
+    }
+    return [];
+  }
+  return entries
+    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !isReservedDirectoryName(e.name))
+    .map((e) => join(dir, e.name));
+}
+
+/**
+ * Recover every story after a restart. Must run before the server accepts requests, because it
+ * takes no lock. A story that cannot be recovered is logged and does not stop the start.
+ */
+export async function recoverAllSetAside(playgroundDir: string): Promise<void> {
+  for (const seriesDir of await subdirectories(playgroundDir)) {
+    for (const storyDir of await subdirectories(seriesDir)) {
+      try {
+        await recoverSetAside(storyDir);
+      } catch (err: unknown) {
+        log.error("Failed to restore a chapter after an interrupted resend", {
+          op: "rename",
+          storyDir,
+          error: errorMessage(err),
+        });
+      }
+    }
+  }
+}
diff --git a/writer/lib/chat-shared.ts b/writer/lib/chat-shared.ts
index 95d1769..26ae983 100644
--- a/writer/lib/chat-shared.ts
+++ b/writer/lib/chat-shared.ts
@@ -44,11 +44,12 @@ import {
   type StreamLlmResult,
   type WriteMode,
 } from "./chat-types.ts";
+import { discardSetAside, recoverSetAside, setAsideLastChapter } from "./chapter-set-aside.ts";
 import { normaliseAppendContent } from "./chat-chapter-io.ts";
 import { streamLlmAndPersist } from "./chat-stream-and-persist.ts";
 import { errorMessage, isNotFound } from "./errors.ts";
 import { readTemplate } from "./prompt-file.ts";
-import type { ContinuePromptResult, LlmConfig } from "../types.ts";
+import type { ChatMessage, ContinuePromptResult, LlmConfig } from "../types.ts";
 import { resolveStoryLlmConfig, StoryConfigValidationError } from "./story-config.ts";
 import { clearGenerationActive, tryMarkGenerationActive } from "./generation-registry.ts";
 
@@ -162,12 +163,44 @@ async function runUnderGenerationLock<T>(
   }
 }
 
+/**
+ * Run `generate` while the last chapter is set aside. The chapter is discarded when `generate`
+ * succeeds and restored in every other case. The caller holds the generation lock.
+ */
+async function replacingLastChapter(
+  storyDir: string,
+  generate: (replacedChapter: number | null) => Promise<ChatResult>,
+): Promise<ChatResult> {
+  try {
+    const replaced = await setAsideLastChapter(storyDir);
+    const result = await generate(replaced);
+    if (replaced !== null) await discardSetAside(storyDir);
+    return result;
+  } catch (err: unknown) {
+    try {
+      await recoverSetAside(storyDir);
+    } catch (restoreErr: unknown) {
+      // The files stay in place for the next request or the next start of the server.
+      log.error("Failed to restore the chapter after a resend", {
+        op: "rename",
+        storyDir,
+        error: errorMessage(restoreErr),
+      });
+    }
+    throw err;
+  }
+}
+
 /**
  * Execute a chat request: resolve template, build prompt, call LLM with
  * streaming, write to file incrementally, and run lifecycle hooks. Thin
  * wrapper around `streamLlmAndPersist({ writeMode: { kind: "write-new-chapter" } })`
  * that handles the chat-specific prep work (auth, story config, prompt build,
  * generation-lock acquisition).
+ *
+ * The prompt is built under the generation lock. Otherwise it could see the
+ * story while a resend has its last chapter set aside, and the answer would
+ * then overwrite this chapter.
  */
 export async function executeChat(options: ChatOptions): Promise<ChatResult> {
   const {
@@ -181,10 +214,16 @@ export async function executeChat(options: ChatOptions): Promise<ChatResult> {
     buildPromptFromStory,
     onDelta,
     signal,
+    replaceLastChapter = false,
   } = options;
   const reqLog = log;
 
-  reqLog.info("Chat execution started", { series, story: name, messageLength: message.length });
+  reqLog.info("Chat execution started", {
+    series,
+    story: name,
+    messageLength: message.length,
+    replaceLastChapter,
+  });
 
   // Mint the per-request correlationId at the inbound boundary so both
   // `prompt-assembly` (via buildPromptFromStory) and `pre-llm-fetch`
@@ -202,41 +241,43 @@ export async function executeChat(options: ChatOptions): Promise<ChatResult> {
   );
   const templateOverride = await resolveTemplateOverride(template, config, log);
 
-  const {
-    messages: templateMessages,
-    ventoError,
-    chapterFiles,
-    chapters,
-  } = await buildPromptFromStory(
-    series,
-    name,
-    storyDir,
-    message,
-    templateOverride,
-    undefined,
-    correlationId,
-  );
-
-  if (ventoError) {
-    throw new ChatError("vento", "Template rendering error", 422, ventoError);
-  }
-
-  if (templateMessages.length === 0) {
-    throw new ChatError("no-prompt", "Failed to generate prompt", 500);
-  }
-
-  const targetChapterNumber = resolveTargetChapterNumber(chapterFiles, chapters);
+  const buildPrompt = async () => {
+    const { messages, ventoError, chapterFiles, chapters } = await buildPromptFromStory(
+      series,
+      name,
+      storyDir,
+      message,
+      templateOverride,
+      undefined,
+      correlationId,
+    );
+    if (ventoError) {
+      throw new ChatError("vento", "Template rendering error", 422, ventoError);
+    }
+    if (messages.length === 0) {
+      throw new ChatError("no-prompt", "Failed to generate prompt", 500);
+    }
+    return { messages, targetChapterNumber: resolveTargetChapterNumber(chapterFiles, chapters) };
+  };
 
-  return await runUnderGenerationLock(series, name, async () => {
+  const generate = async (
+    messages: ChatMessage[],
+    targetChapterNumber: number,
+  ): Promise<ChatResult> => {
     const result = await streamLlmAndPersist({
-      messages: templateMessages,
+      messages,
       llmConfig,
       series,
       name,
       storyDir,
       rootDir: config.ROOT_DIR,
       signal,
-      writeMode: { kind: "write-new-chapter", userMessage: message, targetChapterNumber },
+      writeMode: {
+        kind: "write-new-chapter",
+        userMessage: message,
+        targetChapterNumber,
+        replacesChapter: replaceLastChapter,
+      },
       onDelta,
       hookDispatcher,
       config,
@@ -247,6 +288,19 @@ export async function executeChat(options: ChatOptions): Promise<ChatResult> {
       content: result.chapterContentAfter ?? result.content,
       usage: result.usage,
     };
+  };
+
+  return await runUnderGenerationLock(series, name, async () => {
+    if (replaceLastChapter) {
+      return await replacingLastChapter(storyDir, async (replaced) => {
+        const prompt = await buildPrompt();
+        return await generate(prompt.messages, replaced ?? prompt.targetChapterNumber);
+      });
+    }
+    // Left over when neither the failed resend nor the start of the server could restore it.
+    await recoverSetAside(storyDir);
+    const prompt = await buildPrompt();
+    return await generate(prompt.messages, prompt.targetChapterNumber);
   });
 }
 
@@ -288,32 +342,33 @@ export async function executeContinue(options: ContinueOptions): Promise<Continu
   );
   const templateOverride = await resolveTemplateOverride(template, config, log);
 
-  let promptResult: ContinuePromptResult;
-  try {
-    promptResult = await buildContinuePromptFromStory(
-      series,
-      name,
-      storyDir,
-      templateOverride,
-      correlationId,
-    );
-  } catch (err) {
-    if (err instanceof ContinuePromptError) {
-      throw new ChatError(err.code, err.message, err.httpStatus);
+  return await runUnderGenerationLock(series, name, async () => {
+    await recoverSetAside(storyDir);
+    let promptResult: ContinuePromptResult;
+    try {
+      promptResult = await buildContinuePromptFromStory(
+        series,
+        name,
+        storyDir,
+        templateOverride,
+        correlationId,
+      );
+    } catch (err) {
+      if (err instanceof ContinuePromptError) {
+        throw new ChatError(err.code, err.message, err.httpStatus);
+      }
+      throw err;
     }
-    throw err;
-  }
 
-  const { messages, ventoError, targetChapterNumber, existingContent } = promptResult;
+    const { messages, ventoError, targetChapterNumber, existingContent } = promptResult;
 
-  if (ventoError) {
-    throw new ChatError("vento", "Template rendering error", 422, ventoError);
-  }
-  if (messages.length === 0) {
-    throw new ChatError("no-prompt", "Failed to generate prompt", 500);
-  }
+    if (ventoError) {
+      throw new ChatError("vento", "Template rendering error", 422, ventoError);
+    }
+    if (messages.length === 0) {
+      throw new ChatError("no-prompt", "Failed to generate prompt", 500);
+    }
 
-  return await runUnderGenerationLock(series, name, async () => {
     const result = await streamLlmAndPersist({
       messages,
       llmConfig,
diff --git a/writer/lib/chat-stream-and-persist.ts b/writer/lib/chat-stream-and-persist.ts
index 73b5641..e226322 100644
--- a/writer/lib/chat-stream-and-persist.ts
+++ b/writer/lib/chat-stream-and-persist.ts
@@ -203,7 +203,7 @@ export async function streamLlmAndPersist(args: StreamLlmArgs): Promise<StreamLl
   });
 
   // ── Consume the SSE stream (takes ownership of `file`) ──
-  const { aiContent, sawModelContent, aborted, reasoningLength, tokenUsage } =
+  const { aiContent, sawModelContent, sawEnd, aborted, reasoningLength, tokenUsage } =
     await consumeLlmStream({
       apiResponse: served.apiResponse,
       file,
@@ -251,6 +251,19 @@ export async function streamLlmAndPersist(args: StreamLlmArgs): Promise<StreamLl
     throw new ChatError("no-content", "No content in AI response", 502);
   }
 
+  if (writeMode.kind === "write-new-chapter" && writeMode.replacesChapter && !sawEnd) {
+    const error = "The answer of the AI service was cut off";
+    llmLog.info("LLM error", {
+      type: "error",
+      errorCode: "stream-error",
+      latencyMs: Math.round(performance.now() - llmStartTime),
+      error,
+      partialLength: aiContent.length,
+      reasoningLength,
+    });
+    throw new ChatError("llm-stream", error, 502);
+  }
+
   const fullContent = preContent + aiContent;
   const latencyMs = Math.round(performance.now() - llmStartTime);
   reqLog.info("LLM response completed", {
diff --git a/writer/lib/chat-stream.ts b/writer/lib/chat-stream.ts
index 80ce6a9..3d61fc8 100644
--- a/writer/lib/chat-stream.ts
+++ b/writer/lib/chat-stream.ts
@@ -21,7 +21,11 @@ import { createLogger } from "./logger.ts";
 import type { Logger } from "./logger.ts";
 import { ChatError, type WriteMode } from "./chat-types.ts";
 import type { ChapterTarget, StoryContext } from "./chat-chapter-io.ts";
-import { parseChatCompletionsFrame, parseResponsesFrame } from "./llm-stream-frames.ts";
+import {
+  isFinalFrame,
+  parseChatCompletionsFrame,
+  parseResponsesFrame,
+} from "./llm-stream-frames.ts";
 
 const log = createLogger("llm");
 
@@ -33,6 +37,8 @@ const log = createLogger("llm");
 export type StreamConsumeResult = {
   readonly aiContent: string;
   readonly sawModelContent: boolean;
+  /** Whether the provider marked the end of its answer before the stream ended. */
+  readonly sawEnd: boolean;
   readonly aborted: boolean;
   readonly reasoningLength: number;
   readonly tokenUsage: {
@@ -104,6 +110,7 @@ export async function consumeLlmStream(args: {
 
     let aiContent = "";
     let sawModelContent = false;
+    let sawEnd = false;
     let aborted = false;
     let inThinkBlock = false;
     let reasoningLength = 0;
@@ -164,7 +171,10 @@ export async function consumeLlmStream(args: {
     };
 
     const handlePayload = async (payload: string): Promise<void> => {
-      if (payload === "[DONE]") return;
+      if (payload === "[DONE]") {
+        sawEnd = true;
+        return;
+      }
       let raw: unknown;
       try {
         raw = JSON.parse(payload);
@@ -175,6 +185,7 @@ export async function consumeLlmStream(args: {
         return;
       }
       if (typeof raw !== "object" || raw === null) return;
+      if (isFinalFrame(raw)) sawEnd = true;
 
       const frame =
         transport === "responses" ? parseResponsesFrame(raw) : parseChatCompletionsFrame(raw);
@@ -284,7 +295,7 @@ export async function consumeLlmStream(args: {
       }
     }
 
-    return { aiContent, sawModelContent, aborted, reasoningLength, tokenUsage };
+    return { aiContent, sawModelContent, sawEnd, aborted, reasoningLength, tokenUsage };
   } finally {
     // A failed close must not replace the stream's own result or error.
     await file?.close().catch((err: unknown) => {
diff --git a/writer/lib/chat-types.ts b/writer/lib/chat-types.ts
index 85810e9..a84c1b9 100644
--- a/writer/lib/chat-types.ts
+++ b/writer/lib/chat-types.ts
@@ -46,6 +46,11 @@ export interface ChatOptions {
   readonly buildPromptFromStory: BuildPromptFn;
   readonly onDelta?: (content: string) => void;
   readonly signal?: AbortSignal;
+  /**
+   * Generate a replacement for the last chapter. The prompt does not contain the old chapter,
+   * which comes back unless the generation completes.
+   */
+  readonly replaceLastChapter?: boolean;
 }
 
 /** Successful chat result. */
@@ -188,6 +193,8 @@ export type WriteMode =
       readonly kind: "write-new-chapter";
       readonly userMessage: string;
       readonly targetChapterNumber: number;
+      /** The old chapter is deleted afterwards, so a cut-off answer has to fail. */
+      readonly replacesChapter?: boolean;
     }
   | {
       readonly kind: "append-to-existing-chapter";
diff --git a/writer/lib/llm-stream-frames.ts b/writer/lib/llm-stream-frames.ts
index dbabe04..23b4cb8 100644
--- a/writer/lib/llm-stream-frames.ts
+++ b/writer/lib/llm-stream-frames.ts
@@ -46,6 +46,16 @@ export interface LlmStreamFrame {
   readonly error: string | null;
 }
 
+/** Whether one parsed SSE payload is the last one of a complete answer, on either transport. */
+export function isFinalFrame(raw: object): boolean {
+  const event = raw as LLMStreamChunk & { type?: unknown };
+  return (
+    typeof event.choices?.[0]?.finish_reason === "string" ||
+    event.type === "response.completed" ||
+    event.type === "response.incomplete"
+  );
+}
+
 /** Shared empty frame; every normaliser spreads it and overrides what it read. */
 const EMPTY_FRAME: LlmStreamFrame = {
   content: "",
diff --git a/writer/lib/story-chapter-io.ts b/writer/lib/story-chapter-io.ts
index 8bbb859..81e72b9 100644
--- a/writer/lib/story-chapter-io.ts
+++ b/writer/lib/story-chapter-io.ts
@@ -191,9 +191,9 @@ export type DeleteLastChapterResult =
 /**
  * Delete a story's highest-numbered chapter and reconcile its side artifacts.
  *
- * This is the single shared implementation behind both the HTTP
- * `DELETE /api/stories/:series/:name/chapters/last` route and the WebSocket
- * `chat:resend` path so the two transports behave identically. It:
+ * Implements `DELETE /api/stories/:series/:name/chapters/last`. A resend does
+ * not come here: it sets the chapter aside until its replacement is complete
+ * (`chapter-set-aside.ts`). It:
  *
  *  1. lists chapter files via {@link listChapterFiles};
  *  2. removes the highest-numbered `NNN.md` file;
@@ -204,7 +204,7 @@ export type DeleteLastChapterResult =
  *     `pruneUsage(dirPath, lastNum - 1)`.
  *
  * The caller owns the active-generation guard and the client-response
- * mapping: the helper is intentionally transport-agnostic. Filesystem errors
+ * mapping. Filesystem errors
  * other than the best-effort sidecar cleanups propagate to the caller's catch
  * block.
  *
diff --git a/writer/routes/chat.ts b/writer/routes/chat.ts
index 41f660e..16f596b 100644
--- a/writer/routes/chat.ts
+++ b/writer/routes/chat.ts
@@ -18,7 +18,7 @@ import { errorMessage, problemJson } from "../lib/errors.ts";
 import { executeChat, executeContinue } from "../lib/chat-shared.ts";
 import { translateChatError } from "../lib/chat-error-translate.ts";
 import { createLogger } from "../lib/logger.ts";
-import type { Hono } from "@hono/hono";
+import type { Context, Hono } from "@hono/hono";
 import type { AppDeps } from "../types.ts";
 import type { ContentfulStatusCode } from "@hono/hono/utils/http-status";
 
@@ -38,13 +38,13 @@ export function registerChatRoutes(
   const { safePath, hookDispatcher, buildPromptFromStory, buildContinuePromptFromStory, config } =
     deps;
 
-  app.post("/api/stories/:series/:name/chat", validateParams, async (c) => {
+  const handleChat = async (c: Context, replaceLastChapter: boolean): Promise<Response> => {
     // Validate message body
     let body: Record<string, unknown>;
     try {
       body = await c.req.json();
     } catch (err: unknown) {
-      log.warn(`[POST /api/chat] Malformed request body: ${errorMessage(err)}`);
+      log.warn(`[POST ${c.req.path}] Malformed request body: ${errorMessage(err)}`);
       return c.json(problemJson("Bad Request", 400, "Invalid JSON in request body"), 400);
     }
     const message: unknown = body.message;
@@ -71,6 +71,7 @@ export function registerChatRoutes(
         hookDispatcher,
         buildPromptFromStory,
         signal: c.req.raw.signal,
+        replaceLastChapter,
       });
 
       return c.json(result);
@@ -93,7 +94,11 @@ export function registerChatRoutes(
       }
       return c.json(t.problem, t.status as ContentfulStatusCode);
     }
-  });
+  };
+
+  app.post("/api/stories/:series/:name/chat", validateParams, (c) => handleChat(c, false));
+  // Same request and answer as above; the answer replaces the last chapter.
+  app.post("/api/stories/:series/:name/chat/resend", validateParams, (c) => handleChat(c, true));
 
   app.post("/api/stories/:series/:name/chat/continue", validateParams, async (c) => {
     // Body is ignored per spec — continue always uses the resolved
diff --git a/writer/routes/ws-chat.ts b/writer/routes/ws-chat.ts
index f53de85..df4f84a 100644
--- a/writer/routes/ws-chat.ts
+++ b/writer/routes/ws-chat.ts
@@ -13,21 +13,16 @@
 // You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
 // along with this program.  If not, see <https://www.gnu.org/licenses/>.
 
-import fs from "node:fs/promises";
 import type { WSContext } from "@hono/hono/ws";
-import { errorMessage, isNotFound } from "../lib/errors.ts";
 import { isValidParam } from "../lib/middleware.ts";
 import { createLogger } from "../lib/logger.ts";
 import { executeChat, executeContinue } from "../lib/chat-shared.ts";
 import { translateChatError } from "../lib/chat-error-translate.ts";
 import type { TranslatedChatError } from "../lib/chat-error-translate.ts";
-import { deleteLastChapter } from "../lib/story-chapter-io.ts";
-import { isGenerationActive } from "../lib/generation-registry.ts";
 import { MAX_MESSAGE_LENGTH } from "./ws-auth.ts";
 import type { WsConnection } from "./ws-connection.ts";
 
 const log = createLogger("ws");
-const fileLog = createLogger("file");
 
 /**
  * Send a translated chat error over the WebSocket. An `aborted` outcome maps to
@@ -68,10 +63,28 @@ function sendChatError(
   conn.wsSend(ws, { type: "chat:error", id, detail: t.problem.detail });
 }
 
-export async function handleChatSend(
+export function handleChatSend(
   conn: WsConnection,
   ws: WSContext,
   msg: Record<string, unknown>,
+): Promise<void> {
+  return runChat(conn, ws, msg, false);
+}
+
+/** Like `chat:send`, but the answer replaces the last chapter. */
+export function handleChatResend(
+  conn: WsConnection,
+  ws: WSContext,
+  msg: Record<string, unknown>,
+): Promise<void> {
+  return runChat(conn, ws, msg, true);
+}
+
+async function runChat(
+  conn: WsConnection,
+  ws: WSContext,
+  msg: Record<string, unknown>,
+  replaceLastChapter: boolean,
 ): Promise<void> {
   const id = msg.id;
   const series = msg.series;
@@ -84,7 +97,8 @@ export async function handleChatSend(
     typeof story !== "string" ||
     typeof message !== "string"
   ) {
-    conn.wsSend(ws, { type: "error", detail: "Invalid chat:send parameters" });
+    const type = replaceLastChapter ? "chat:resend" : "chat:send";
+    conn.wsSend(ws, { type: "error", detail: `Invalid ${type} parameters` });
     return;
   }
 
@@ -113,6 +127,7 @@ export async function handleChatSend(
         conn.wsSend(ws, { type: "chat:delta", id, content });
       },
       signal,
+      replaceLastChapter,
     });
     conn.wsSend(ws, { type: "chat:done", id, usage: result.usage });
   } catch (err: unknown) {
@@ -171,85 +186,6 @@ export async function handleChatContinue(
   }
 }
 
-export async function handleChatResend(
-  conn: WsConnection,
-  ws: WSContext,
-  msg: Record<string, unknown>,
-): Promise<void> {
-  const id = msg.id;
-  const series = msg.series;
-  const story = msg.story;
-
-  if (
-    typeof id !== "string" ||
-    typeof series !== "string" ||
-    typeof story !== "string" ||
-    typeof msg.message !== "string"
-  ) {
-    conn.wsSend(ws, { type: "error", detail: "Invalid chat:resend parameters" });
-    return;
-  }
-
-  if (!isValidParam(series) || !isValidParam(story)) {
-    conn.wsSend(ws, { type: "chat:error", id, detail: "Invalid series or story name" });
-    return;
-  }
-
-  if ((msg.message as string).length > MAX_MESSAGE_LENGTH) {
-    conn.wsSend(ws, { type: "chat:error", id, detail: "Message exceeds maximum length" });
-    return;
-  }
-
-  // Delete last chapter before re-sending. Validate the path first so an
-  // invalid identifier resolves to "Invalid path" before any business guard.
-  const storyDir = conn.deps.safePath(series, story);
-  if (!storyDir) {
-    conn.wsSend(ws, { type: "chat:error", id, detail: "Invalid path" });
-    return;
-  }
-
-  // Reject deletion while a generation is streaming into this story so the
-  // resend cannot unlink the chapter file mid-stream.
-  if (isGenerationActive(series, story)) {
-    conn.wsSend(ws, { type: "chat:error", id, detail: "Generation in progress for this story" });
-    return;
-  }
-
-  try {
-    // Distinguish a missing story directory ("Story not found") from an
-    // existing-but-empty story ("No chapters to delete"); listChapterFiles
-    // returns [] on NotFound, so stat first to preserve that distinction.
-    await fs.stat(storyDir);
-    const result = await deleteLastChapter(storyDir);
-    if (!result.ok) {
-      conn.wsSend(ws, { type: "chat:error", id, detail: "No chapters to delete" });
-      return;
-    }
-    fileLog.info("Chapter deleted (resend)", {
-      op: "delete",
-      storyDir,
-      chapter: result.deleted,
-    });
-  } catch (err: unknown) {
-    if (isNotFound(err)) {
-      conn.wsSend(ws, { type: "chat:error", id, detail: "Story not found" });
-      return;
-    }
-    fileLog.error("Failed to delete last chapter (resend)", {
-      op: "delete",
-      id,
-      series,
-      story,
-      error: errorMessage(err),
-    });
-    conn.wsSend(ws, { type: "chat:error", id, detail: "Failed to delete last chapter" });
-    return;
-  }
-
-  // Proceed with chat:send logic
-  await handleChatSend(conn, ws, msg);
-}
-
 export function handleChatAbort(conn: WsConnection, msg: Record<string, unknown>): void {
   const id = msg.id;
   if (typeof id !== "string") return;
diff --git a/writer/server.ts b/writer/server.ts
index 09383e0..be9c692 100644
--- a/writer/server.ts
+++ b/writer/server.ts
@@ -24,6 +24,7 @@ import { PluginManager } from "./lib/plugin-manager.ts";
 import { createSafePath, verifyPassphrase } from "./lib/middleware.ts";
 import { createTemplateEngine } from "./lib/template.ts";
 import { createStoryEngine } from "./lib/story.ts";
+import { recoverAllSetAside } from "./lib/chapter-set-aside.ts";
 import { loadThemes } from "./lib/themes.ts";
 import { createApp, initPluginRoutes, registerSpaFallback } from "./app.ts";
 import { serveHttp } from "./runtime/http.ts";
@@ -60,6 +61,12 @@ const pluginManager = new PluginManager(
 installLegacySpecifiers(config.ROOT_DIR);
 await pluginManager.init();
 
+// ── Interrupted resends ─────────────────────────────────────────
+// A reader-only server may share the playground with a writer that is generating right now.
+if (process.env.HEARTREVERIE_READER_ONLY !== "1") {
+  await recoverAllSetAside(config.PLAYGROUND_DIR);
+}
+
 // ── Theme system ────────────────────────────────────────────────
 await loadThemes(config.THEME_DIR);
 
diff --git a/writer/types/ws.ts b/writer/types/ws.ts
index ccb35f9..d3f5d6d 100644
--- a/writer/types/ws.ts
+++ b/writer/types/ws.ts
@@ -34,7 +34,7 @@ export interface WsChatSendMessage {
   readonly message: string;
 }
 
-/** Client-to-server: resend (delete last chapter + re-send). */
+/** Client-to-server: resend (the answer replaces the last chapter). */
 export interface WsChatResendMessage {
   readonly type: "chat:resend";
   readonly id: string;
````

### Patch: docs

````diff
diff --git a/AGENTS.md b/AGENTS.md
index 349e853..e0d5ca5 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -42,6 +42,7 @@ writer/                   # Backend server (Hono, TypeScript ESM, Bun)
     chat-types.ts         # Shared chat types
     story.ts              # Story/chapter file operations
     story-chapter-io.ts   # Chapter file read/write primitives
+    chapter-set-aside.ts  # Keeps the last chapter while a resend replaces it
     story-prompt-builder.ts # buildPromptFromStory()
     story-config.ts       # Per-story LLM config: read/write/validate/resolve + STORY_LLM_CONFIG_KEYS whitelist
     generation-registry.ts # In-memory refcounted registry marking stories with active LLM generation (guards edit/rewind/branch)
@@ -433,7 +434,7 @@ The server exposes a WebSocket endpoint at `GET /api/ws` for real-time streaming
 - **Single connection** — one WebSocket per client, registered before body-limit and auth middleware in `writer/app.ts`
 - **First-message auth** — client sends `{ type: "auth", passphrase }` as the first message; server validates with timing-safe comparison, responds `auth:ok` or `auth:error` (close code 4001)
 - **JSON protocol** — all messages are `{ type: "...", ... }` discriminated unions defined in `writer/types.ts` (`WsClientMessage` / `WsServerMessage`)
-- **Chat streaming** — `chat:send` / `chat:resend` messages trigger LLM generation via shared `executeChat()` function in `writer/lib/chat-shared.ts`; each SSE chunk is dual-written (file + WebSocket `chat:delta`); completed with `chat:done` (includes optional `usage: TokenUsageRecord | null` field) or `chat:error`
+- **Chat streaming** — `chat:send` / `chat:resend` messages trigger LLM generation via shared `executeChat()` function in `writer/lib/chat-shared.ts`; each SSE chunk is dual-written (file + WebSocket `chat:delta`); completed with `chat:done` (includes optional `usage: TokenUsageRecord | null` field) or `chat:error`. A resend sets the last chapter and its companion files aside in `_resend/` (`writer/lib/chapter-set-aside.ts`), discards them when the generation completes and restores them otherwise; the server start recovers interrupted resends
 - **Stop generation** — `chat:abort` message cancels an active LLM generation; backend closes the upstream LLM connection via `AbortSignal`, preserves partial chapter content, and responds with `chat:aborted`
 - **Plugin action streaming** — `plugin-action:run` / `plugin-action:abort` client envelopes drive the `POST /api/plugins/:pluginName/run-prompt` route over WebSocket; the server emits `plugin-action:delta` (per-chunk progress), `plugin-action:done` (final `{ content, usage, chapterUpdated, appendedTag }` payload), `plugin-action:error` (RFC 9457 Problem Details), or `plugin-action:aborted` (skips the chapter append and the `post-response` dispatch). The HTTP fallback returns the final JSON only with no streaming progress.
 - **Story subscription** — `subscribe` message starts 1-second server-side polling of a story's chapter directory; pushes `chapters:updated` on count change and `chapters:content` on last-chapter content change
diff --git a/docs/author/writer-ui.md b/docs/author/writer-ui.md
index cede99f..c63cea9 100644
--- a/docs/author/writer-ui.md
+++ b/docs/author/writer-ui.md
@@ -42,7 +42,7 @@ app_commit: 4534325
 
 - **✨ 發送**：以輸入框內容作為 `user_input`，呼叫 LLM 並把回應串流寫入下一個章節檔。
 - **⏭ 續寫**：在最近一個章節的尾端追加生成，不開新章。
-- **🔄 重送**：用上一次的 `user_input` 重新生成；常用於不滿意 AI 上一回合的產出。
+- **🔄 重送**：用上一次的 `user_input` 重新生成；常用於不滿意 AI 上一回合的產出。新的章節完成後才會取代最後一章；生成失敗或按下「停止」時，原本的章節會恢復，新生成的部分文字不會保留。
 - **⏹ 停止**：中止串流中的請求。
 
 輸入框上方為 `PluginActionBar`，由外掛透過 `actionButtons` manifest 欄位貢獻互動按鈕，詳見[動作按鈕](action-buttons.md)。
diff --git a/docs/reference/api.md b/docs/reference/api.md
index 1811fdd..0bde5bd 100644
--- a/docs/reference/api.md
+++ b/docs/reference/api.md
@@ -12,6 +12,7 @@
 | GET | `/api/stories/:series/:story/chapters/:n` | 讀取單一章節 |
 | PUT | `/api/stories/:series/:story/chapters/:n` | 寫入章節 |
 | POST | `/api/stories/:series/:story/chat` | 串流發起 LLM 回合 |
+| POST | `/api/stories/:series/:story/chat/resend` | 重新生成最後一章；生成未完成時保留原本的章節 |
 
 ## Story Image Serving
 
````
