# Design

## Context

Both pages delay their requests with `setTimeout`. `PluginSettingsPage.vue` clears its timer in `onBeforeUnmount`, but the router reuses the component when only the plugin name changes, so `watch(pluginName)` is the only sign of the switch. `TemplateEditorPage.vue` clears nothing.

Measured in a browser: an edit followed by a click on another plugin sends `POST /api/plugins/polish/settings/validate`; an edit in the template editor followed by a click on another page sends `POST /api/templates/preview` after the page is gone.

## Goals / Non-Goals

**Goals:** no request and no result for a page or plugin that is no longer open.

**Non-Goals:**

- `loadAll()` of the plugin settings page. A slow load of the first plugin can still overwrite the data of the second; that needs its own treatment.
- `runLint()` and `runPreview()` that are already running when the template editor closes. Their results go to a component that no longer renders.
- The debounce in `VentoCodeEditor.vue`.

## Decisions

### `reader-src/src/components/PluginSettingsPage.vue`

A counter rather than an `AbortController`: it also covers an older answer that overtakes a newer one, and the `fetch` call stays as it is. Replace the block from `let validateTimer` to the present `onBeforeUnmount(…)` call with:

```ts
let validateTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleValidate(): void {
  if (validateTimer !== null) clearTimeout(validateTimer);
  validateTimer = setTimeout(() => {
    validateTimer = null;
    void runValidate();
  }, 300);
}

// Each run and each cancellation takes a new number, so a response that
// arrives late is recognised and ignored.
let validateRun = 0;
function cancelValidate(): void {
  if (validateTimer !== null) clearTimeout(validateTimer);
  validateTimer = null;
  validateRun++;
}

onBeforeUnmount(cancelValidate);
```

In `runValidate()`, add `const run = ++validateRun;` after the check of `schema.value`, and `if (run !== validateRun) return;` directly before the assignment of `errors.value` from the response. In `watch(pluginName, …)`, call `cancelValidate();` before `void loadAll();`.

### `reader-src/src/components/TemplateEditorPage.vue`

Import `onBeforeUnmount` from `vue` and add after `schedulePreview()`:

```ts
onBeforeUnmount(() => {
  if (previewTimer) clearTimeout(previewTimer);
});
```

### Tests

`reader-src/src/components/__tests__/PluginSettingsPage.test.ts`: import `nextTick` and `reactive` from `vue` at the top, remove the later `import { reactive } from "vue";`, and add before the test whose name starts with "renders displayName from /api/plugins in heading":

```ts
  it("drops a pending live validation when another plugin is opened", async () => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "hi" },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await wrapper.find("input[type='text']").setValue("changed");
      expect(vi.getTimerCount()).toBe(1);
      routeStub.params.pluginName = "plugin-b";
      await nextTick();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
      routeStub.params.pluginName = "demo";
    }
  });

  it("ignores a validation response that arrives after another plugin was opened", async () => {
    installFetch({
      schema: { type: "object", properties: { greeting: { type: "string" } } },
      settings: { greeting: "hi" },
    });
    let answer!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    const inner = globalThis.fetch;
    const validated: string[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (!url.endsWith("/settings/validate")) return inner(url, init);
      validated.push(url);
      return pending;
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await wrapper.find("input[type='text']").setValue("changed");
      vi.runAllTimers();
    } finally {
      vi.useRealTimers();
    }
    await flushPromises();
    expect(validated).toEqual(["/api/plugins/demo/settings/validate"]);
    try {
      routeStub.params.pluginName = "plugin-b";
      await flushPromises();
      answer(
        makeResponse(200, {
          errors: [{ path: "greeting", keyword: "type", message: "x", params: {} }],
          warnings: [],
        }),
      );
      await flushPromises();
      expect(wrapper.find("button[type='submit']").attributes("disabled")).toBeUndefined();
    } finally {
      routeStub.params.pluginName = "demo";
    }
  });
```

`Promise.withResolvers` is not available here: the frontend compiles against ES2022.

`reader-src/src/components/__tests__/TemplateEditorPage.test.ts`: give the component in the `vi.mock` of `VentoCodeEditor.vue` the option `name: "VentoCodeEditorStub"`, and add as the last test:

```ts
  it("drops a pending preview when the page unmounts", async () => {
    setupFetch({
      "GET /api/templates": () =>
        jsonResponse({
          entries: [{ templatePath: "system.md", kind: "system", editable: true }],
        }),
      "GET /api/templates/variables": () => jsonResponse({ variables: [] }),
      "GET /api/templates/source": () => jsonResponse({ source: "hello" }),
      "POST /api/templates/lint": () => jsonResponse({ diagnostics: [] }),
      "POST /api/templates/preview": () => jsonResponse({ kind: "messages", messages: [] }),
    });
    const w = mount(TemplateEditorPage);
    await flushPromises();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      w.findComponent({ name: "VentoCodeEditorStub" }).vm.$emit("update:source", "changed");
      expect(vi.getTimerCount()).toBe(1);
      w.unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
```

### Browser check

Save as `$T/leave.js`. It counts the requests of the app and clicks through the pages within the delays.

```js
(async () => {
  const sent = [];
  const original = window.fetch;
  window.fetch = (url, init) => { sent.push(`${init?.method ?? "GET"} ${url}`); return original(url, init); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const edit = () => {
    const input = document.querySelector("input[type='number']");
    input.value = String(Number(input.value) + 1);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const open = (name) => document.querySelector(`a[href$="${name}"]`).click();
  const seen = () => sent.splice(0).filter((s) => /validate|preview/.test(s));
  const result = {};
  edit(); await wait(800); result.stay = seen();
  edit(); open("/plugins/polish"); await wait(800); result.otherPlugin = seen();
  open("/plugins/context-compaction"); await wait(800); sent.length = 0;
  edit(); open("/settings/llm"); await wait(800); result.leave = seen();
  open("/settings/template-editor"); await wait(1500); sent.length = 0;
  const type = () => {
    document.querySelector(".cm-content").focus();
    document.execCommand("insertText", false, "x");
  };
  type(); await wait(1200); result.editorStay = seen();
  type(); await wait(50); open("/settings/llm"); await wait(1200); result.editorLeave = seen();
  window.fetch = original;
  return JSON.stringify(result);
})()
```

Expected: `stay` holds one validation of `context-compaction`, `editorStay` holds one preview, and `otherPlugin`, `leave` and `editorLeave` are empty. On the base commit, `otherPlugin` holds a validation of `polish` and `editorLeave` holds a preview.

## Risks / Trade-offs

- [A cancelled validation is not repeated when the user comes back] → the page then loads the saved settings, so the edit is gone as before.
