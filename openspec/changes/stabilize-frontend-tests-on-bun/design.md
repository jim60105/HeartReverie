# Design

## Context

All numbers were measured on 2026-12-28 with Bun 1.4.4, vitest 4.1.4 and happy-dom 20.9.0, in scratch clones of `f52437d` unless stated otherwise. The apply phase measured the unmodified code again at `bbc3c7c`, which differs only in planning files.

### Cause

1. `PromptEditor.vue` loads its variable catalog on mount through `getVariables()`. `PromptEditor.test.ts` and `PromptEditorPage.test.ts` do not mock that call. happy-dom sends a real request to `http://localhost:3000`, where nothing listens.
2. Most of these tests end before the connection is refused. The component then prints `[PromptEditor] catalog fetch failed` after the last test.
3. In the vitest worker each console message is the RPC call `onUserConsoleLog`, which nobody awaits. At the end of a file, `execute()` in `vitest/dist/chunks/init.*.js` calls `rpcDone()`, which waits only for the calls that are pending at that moment, and then rejects every call that is still pending. A message sent during the wait is rejected with `EnvironmentTeardownError`. vitest reports that as an unhandled rejection and exits 1.

An instrumented run confirmed this. The only console messages after the end of a file were 9 catalog messages from these two files, and all 185 errors in the logs of the runs below named one of them: 184 `PromptEditor.test.ts`, 1 `PromptEditorPage.test.ts`.

The race is not specific to Bun: Node.js 26 showed the same error in natural runs. vitest issue [#11153](https://github.com/vitest-dev/vitest/issues/11153) describes it, and its maintainers call the late output a fault of the tests. Vitest 5.1.0 stops reporting it; no 4.1 release up to 4.1.12 contains that fix.

### Other work that outlives a test

A run that kept each file open for five seconds found more requests. Today they are harmless only because the files end sooner:

| Test file (`reader-src/src/`) | Requests that reached happy-dom's network layer |
| --- | --- |
| `components/__tests__/PromptEditor.test.ts` | catalog, template lint, 300 ms after a change |
| `components/__tests__/PromptEditorPage.test.ts` | catalog, prompt preview |
| `components/__tests__/SettingsLayout.test.ts` | `/api/plugins` |
| `components/__tests__/widgets/dynamic-widgets.test.ts` | `/api/opt` |
| `composables/__tests__/usePlugins.test.ts` | four plugin stylesheets, through `<link>` |
| `components/__tests__/PluginSettingsPage.test.ts` | live validation, 300 ms after an edit |
| `components/__tests__/VentoCodeEditor.test.ts` | template lint |
| `components/__tests__/MainLayout.chat-input-visibility.test.ts`, `composables/__tests__/useChapterNav-chat-input-visibility.test.ts`, `composables/__tests__/useChapterNav-hook.test.ts`, `composables/__tests__/useChapterNav-race.test.ts`, `router/__tests__/router.test.ts` | chapter polling, every 3 s |

If a developer has a server on port 3000, these requests reach it.

### Failure rate of the present setup

Environment `env -i HOME PATH CI=true`, one run at a time per set of CPUs:

| Machine | Command | Failed runs |
| --- | --- | --- |
| 24 CPUs | `test:frontend` | 26 of 100 |
| 24 CPUs | `test:frontend:coverage` | 12 of 60 |
| 4 CPUs (`taskset`, the size of a CI runner) | `test:frontend` | 11 of 60 |
| 4 CPUs | `test:frontend:coverage` | 10 of 60 |

Every failure was this error. vitest uses a quieter reporter when it finds the variables of an AI agent such as `CLAUDECODE`; the rate was then 16 of 100. Measurements therefore need the clean environment.

### Measurements with a slow reporter

A second reporter that answers each console message one second late widens the race. How often the seven `PromptEditor*` files then fail differs from series to series:

| Series, in order | Failed runs without the change |
| --- | --- |
| Planning, scratch clone | 10 of 10 (0 of 10 with the change) |
| Apply, worktree | 0 of 5 |
| Apply, scratch clone, half of the runs on 4 CPUs | 14 of 20 |
| Apply, worktree and scratch clone in turns | 1 of 10 and 1 of 10 |

The apply series lie within five minutes on the same machine and the same code. The reason for the change of the rate is unknown. The reporter can therefore show that the race exists, but a few clean runs with it do not show that the race is gone.

The apply phase also ran `test:frontend` in turns without the slow reporter: 1 of 20 failed in the worktree and 6 of 20 in the scratch clone. The two places may differ, but these numbers are too small to tell. All 23 failed runs of the apply phase showed the error above, and each error named `PromptEditor.test.ts`.

## Goals / Non-Goals

**Goals:** no frontend test leaves work running that prints or sends a request later; an unmocked `fetch` that starts before the last hook of its test file fails that file every time.

**Non-Goals:** a vitest or happy-dom upgrade; other pools, isolation settings or runtimes; `onUnhandledError`, `dangerouslyIgnoreUnhandledErrors`, `silent` or `--disableConsoleIntercept`; retry loops; changes to `package.json`, `bun.lock` or `.github/workflows/`; warnings that tests print while they run; the preview timer in `TemplateEditorPage.vue`, which has the same missing cleanup but no test that leaks it; the plugin repository.

## Decisions

### Fix the tests at the source

The variants ran in turns on 4 CPUs so that load affected all of them equally. "Natural" is the whole suite; "slow reporter" is the test described above. Because its rate changes, a failure in that column shows that the variant is still affected, but a zero shows little. No verdict rests on such a zero.

| Variant | Natural | Slow reporter | Verdict |
| --- | --- | --- | --- |
| Present setup | 11 of 60 | 10 of 10 | |
| **This change**, plain and coverage | 0 of 60 and 0 of 60 | 0 of 10 | chosen |
| vitest 4.1.12 | 6 of 60 | 5 of 5 | does not contain the fix |
| vitest 5.1.2 | 13 tests fail in every run | 0 of 5 | a major upgrade; it stops reporting the late message (see "Cause"), the requests stay |
| `--pool=threads` | 0 of 60 | 0 of 5 | probably only makes the race narrower; the requests and the late output stay |
| `--maxWorkers=1` | 0 of 20 | 5 of 5 | slower, and still open to the race |
| `--no-isolate` | 37 tests fail | 5 of 5 | breaks the suite |
| `--pool=vmThreads` | 22 tests fail | not run | breaks the suite |
| `--silent` | not run | 3 of 5 | filters the messages only after they were sent |
| `--disableConsoleIntercept` | 0 of 60 | 0 of 5 | avoids the RPC call; the output loses its test names and the requests stay |
| Node.js 26 | 8 of 60, and 8 tests fail in every run | 0 of 5 | a second runtime, still affected |

In the natural runs `--pool=threads` and `--disableConsoleIntercept` kept the exit code clean, and both still report real errors. They are rejected because the tests would go on sending requests to port 3000 and nothing would stop new ones. Fixing the tests removes the late output itself, and the guard keeps it from coming back.

### Guard: `reader-src/src/__tests__/no-network.ts`

Create the file with exactly this content:

```ts
// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import type { DetachedWindowAPI } from "happy-dom";
import { enableAutoUnmount } from "@vue/test-utils";

const unmockedRequests: string[] = [];

const { happyDOM } = window as unknown as { happyDOM: DetachedWindowAPI };
happyDOM.settings.fetch.interceptor = {
  beforeAsyncRequest({ request, window }) {
    unmockedRequests.push(`${request.method} ${request.url}`);
    return Promise.resolve(new window.Response(null, { status: 503 }));
  },
};

export function failOnUnmockedRequests(): void {
  const requests = unmockedRequests.splice(0);
  if (requests.length > 0) {
    throw new Error(`Unmocked network request: ${requests.join(", ")}`);
  }
}

afterEach(failOnUnmockedRequests);
// Hooks run in reverse order: components are unmounted before the check above.
enableAutoUnmount(afterEach);
afterAll(failOnUnmockedRequests);
```

The interceptor sits below `fetch`, so a test that stubs `fetch` never reaches it, and `vi.unstubAllGlobals()` cannot remove it. The application catches most request errors, so an error thrown inside the request would go unnoticed; the hooks report it instead.

`reader-src/vite.config.ts`, in `test`:

```ts
    environment: "happy-dom",
    environmentOptions: {
      happyDOM: {
        // Plugin stylesheets are only checked as DOM nodes; never download them.
        settings: { disableCSSFileLoading: true, handleDisabledFileLoadingAsSuccess: true },
      },
    },
```

and, after `globals: true,`:

```ts
    setupFiles: ["src/__tests__/no-network.ts"],
```

The second happy-dom setting is needed because a disabled stylesheet otherwise fires `error`, and `usePlugins` then removes the `<link>` that the tests look for. vitest leaves setup files out of the coverage report by itself.

`enableAutoUnmount` may be called only once per file. Delete the call and its import from `components/__tests__/LlmSettingsPage.extra.test.ts`; keep the other imports of that line.

### Guard test: `reader-src/src/__tests__/no-network.test.ts`

```ts
// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import type { DetachedWindowAPI } from "happy-dom";

describe("no-network guard", () => {
  it("answers an unmocked request locally and reports it once", async () => {
    // Importing the guard installs it, so first check that `setupFiles` did.
    const { happyDOM } = window as unknown as { happyDOM: DetachedWindowAPI };
    expect(happyDOM.settings.fetch.interceptor).toBeTruthy();
    const { failOnUnmockedRequests } = await import("@/__tests__/no-network");

    const response = await fetch("/api/unmocked", { method: "POST" });

    expect(response.status).toBe(503);
    expect(failOnUnmockedRequests).toThrow(
      "Unmocked network request: POST http://localhost:3000/api/unmocked",
    );
    expect(failOnUnmockedRequests).not.toThrow();
  });
});
```

The import of the guard also installs it. Without the first assertion the test would pass even if `setupFiles` were missing. That the hooks call the check is shown by the probes in task 4.3, not by a permanent test.

The four tests under "CSS injection" in `usePlugins.test.ts` cover the stylesheet scenario without a change: without the happy-dom settings, the guard fails them.

### Edits to existing tests

All paths are below `reader-src/src/`. Do not change assertions.

- `components/__tests__/PromptEditor.test.ts` and `components/__tests__/PromptEditorPage.test.ts`: add at the top level, after the existing `vi.mock` calls:

  ```ts
  vi.mock("@/lib/template-api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/template-api")>()),
    getVariables: () => Promise.resolve({ variables: [] }),
  }));
  ```

  A stub of `fetch` is not enough here: the catalog request starts some microtasks after the mount, possibly after `vi.unstubAllGlobals()`.
- `components/__tests__/PromptEditorPage.test.ts`: import `mockFetchJson` from `@/__tests__/setup`; in the `describe` add `beforeEach(() => { mockFetchJson({ messages: [] }); })` and `afterEach(() => { vi.unstubAllGlobals(); })`. This answers the preview request.
- `components/__tests__/SettingsLayout.test.ts`: import `mockFetchJson` and call `mockFetchJson([])` in the existing `beforeEach`.
- `components/__tests__/widgets/dynamic-widgets.test.ts`: import `mockFetchJson`; in `describe("ComboboxWidget")` add `beforeEach` with `mockFetchJson({ options: [] })` and `afterEach` with `vi.unstubAllGlobals()`.
- `components/__tests__/MainLayout.chat-input-visibility.test.ts`, `composables/__tests__/useChapterNav-chat-input-visibility.test.ts`, `composables/__tests__/useChapterNav-hook.test.ts`, `composables/__tests__/useChapterNav-race.test.ts` and the first `describe` of `router/__tests__/router.test.ts`: make this the first statement of `beforeEach`, and `vi.useRealTimers();` the first statement of `afterEach`:

  ```ts
  // Hold the polling interval that loadFromBackend() starts.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  ```

  Fake only these two functions; the tests wait with a real `setTimeout`.

`VentoCodeEditor.test.ts` and `usePlugins.test.ts` need no edit: the unmount clears the lint timer, and the happy-dom settings stop the stylesheet requests.

### Plugin settings page

`PluginSettingsPage.vue` never clears `validateTimer`, so it validates up to 300 ms after the user has left. Import `onBeforeUnmount` from `vue` and add after `scheduleValidate()`:

```ts
onBeforeUnmount(() => {
  if (validateTimer !== null) clearTimeout(validateTimer);
});
```

Add to `PluginSettingsPage.test.ts`, before the test whose name starts with "renders displayName from /api/plugins in heading":

```ts
  it("drops a pending live validation when the page unmounts", async () => {
    installFetch({
      schema: {
        type: "object",
        properties: { greeting: { type: "string" } },
      },
      settings: { greeting: "hi" },
    });
    const wrapper = mount(PluginSettingsPage);
    await flushPromises();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await wrapper.find("input[type='text']").setValue("changed");
      expect(vi.getTimerCount()).toBe(1);
      wrapper.unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
```

It fails without the hook. The live specs do not describe this timer, so there is no requirement for it.

This is the only edit that reaches users, so it is also checked in the container. `scripts/podman-build-run.sh` is not usable for that, because it reads the maintainer's `.env` and mounts the real `playground/`. Build both images by hand instead:

- the core image from this branch and the plugin image from a clone of the plugin repository's `master`, both tagged `:c10`;
- for contrast, the same pair with the core image from a clean clone of `<base>`, also tagged `:c10` under other names;
- container `hr-c10` on host port 18081, with a throwaway passphrase, a new empty directory as `/app/playground` and no other mount.

In a browser session of its own, record the requests of a plugin's settings page. Edit a field and leave for a page outside the plugin settings, so that the settings page is gone from the document within 300 ms: no `POST` to `/settings/validate` follows. The base image sends one to `/api/plugins/undefined/settings/validate`, because the route no longer has a plugin name, and logs a 404. Then edit a field and stay: the request is sent and answered. The server log and the browser console show no new errors.

### Wording corrections

- `writer/lib/chat-llm-fetch.ts`: the phrase spans two comment lines above `const init`. Replace them:

  ```ts
      // `timeout` is specific to Bun, which otherwise ends a request after five
      // minutes of silence. A slow model may need longer; `signal` still aborts.
  ```

  with:

  ```ts
      // `timeout` is specific to Bun, which otherwise ends a request after about
      // six minutes of silence. A slow model may need longer; `signal` still aborts.
  ```

  A trial with the default limit failed after 361 seconds.
- `tests/writer/lib/chat_llm_fetch_idle_test.ts`: replace the two comment lines above `const { code, stdout, stderr }`:

  ```ts
      // Lowers Bun's default limit of five minutes; one second takes effect
      // after eight.
  ```

  with:

  ```ts
      // Lowers Bun's default limit of about six minutes; one second takes
      // effect after eight.
  ```
- `AGENTS.md`, "TypeScript/Vue — Frontend", after the line that starts with "- Test with Vitest", add:

  ```markdown
  - Mock every request in a frontend test. `reader-src/src/__tests__/no-network.ts` fails a test file that sends one
  ```
- `CHANGELOG.md`, `[Unreleased]`, last bullet of `### Changed`:

  ```markdown
  - **Requests from backend plugins end after about six minutes without data.** Bun's `fetch` aborts a request that receives nothing for that long with a `TimeoutError`; Deno has no such limit. The engine turns the limit off for its own model requests, but not for requests that a plugin sends. If your plugin calls a slower service, such as image generation, pass `timeout: false` together with your own limit, for example `signal: AbortSignal.timeout(15 * 60 * 1000)`.
  ```

### Acceptance for an intermittent failure

The checks complement each other:

1. **The guard** is the direct proof. With the guard and without the edits to the tests, the suite fails in every run and names at least the four files that send requests during their tests (task 2.1). With the edits it passes (task 2.2). This does not depend on timing.
2. **Alternating runs** of the real commands show the effect on the exit code. One run of the unmodified base commit, the control, and one run of the final code take turns until each has 50 runs per command. Every run of the final code must pass. The control must fail with `EnvironmentTeardownError` at least once per command: the failure rate changes over time, so clean runs count only if the failure could have happened during the same period. If the control never fails for a command, the series says nothing about that command; report that and do not claim it.
3. **Slow reporter**, ten runs. This is only a supporting check, because its rate without the change was between 0 of 5 and 10 of 10.
4. **Probes** that must fail, listed in task 4.3. They show that failing tests and unhandled errors still make both commands exit 1.

The control also measures the rate that the 50 clean runs have to be compared with. At the 17% of the earlier series, 50 clean runs in a row would have a probability of about 0.01%; at 5% it would still be about 8%. A control that fails only a few times is therefore weak support; report it as such.

`$PV/base` and `$PV/final` are clean clones of `<base>` and of the final code, each after `bun install --frozen-lockfile`:

```bash
#!/usr/bin/env bash
# Usage: PV=<absolute directory> bash alternate.sh > alternate.log
: "${PV:?set PV to an absolute directory}"
run_side() { # <base|final> <script> <run>
  (cd "$PV/$1" && env -i HOME="$HOME" PATH="$PATH" CI=true bun run "$2") \
    > "$PV/$1-${2//:/-}-$3.log" 2>&1
}
alternate() {
  local script i hits other
  for script in test:frontend test:frontend:coverage; do
    hits=0 other=0
    for i in $(seq 1 50); do
      if ! run_side base "$script" "$i"; then
        if grep -q EnvironmentTeardownError "$PV/base-${script//:/-}-$i.log"; then
          hits=$((hits + 1))
        else
          other=$((other + 1))
        fi
      fi
      run_side final "$script" "$i" ||
        { echo "FAIL $script run $i (control so far: $hits of $i)"; return 1; }
    done
    echo "$script: final 50/50 passed, control failed $hits/50, other control failures $other"
    [ "$hits" -gt 0 ] || echo "INCONCLUSIVE $script: the control never failed"
  done
}
alternate
```

The script stops at the first failure of the final code and never repeats a failed run. Judge the result by the printed lines and record the commits of both clones. Do not start the series again after a failure. Start it in the background, on a machine without other heavy load; with 24 CPUs it takes about a quarter of an hour.

During planning, a trial of this change on 24 CPUs passed 50 plain and 50 coverage runs, without a control. Fifty clean runs alone only show that the remaining rate is below about 6%.

Result of the series in the apply phase, `bbc3c7c` against `e7bf227`, 24 CPUs, twelve minutes:

| Command | Control failed | Final code failed |
| --- | --- | --- |
| `test:frontend` | 11 of 50 | 0 of 50 |
| `test:frontend:coverage` | 11 of 50 | 0 of 50 |

Every failure of the control was `EnvironmentTeardownError` and named `PromptEditor.test.ts`.

`$PV` is the absolute path of a directory outside the repository; set it again in every new shell. It holds the logs and `slow-log-reporter.mjs`:

```js
// Answers every console message late, which widens the shutdown race.
export default class {
  async onUserConsoleLog() {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
```

### Review

The maintainer reads the new changelog entry before the release and judges whether plugin authors will understand it. No test covers this.

## Risks / Trade-offs

- [A request that starts after the last hook of a file, for example from a forgotten timer, is not reported, and what the application prints about it can still cause the old error] → it opens no connection, and task 2.2 looks for such work with a five-second wait. The present suite has none.
- [Connections other than `fetch` are not covered: synchronous `XMLHttpRequest` and `WebSocket`] → the reader uses no `XMLHttpRequest`, and the tests replace `WebSocket`.
- [A `fetch` of a `data:` URL would be reported although it needs no connection] → no test does this. Exempt it in the interceptor when one needs it.
- [Another late console message brings the error back] → the guard covers requests, which caused every failure seen so far. A new case shows the same error text and names its test file; fix that test.
- [The guard fails randomly on a slow machine because of a forgotten timer] → the timers found by the long wait are all held or cleared. Twelve full runs, four at a time on two CPUs, passed.
- [Unmounting after each test changes a result] → all 1019 existing tests pass with it.
