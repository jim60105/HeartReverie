# Tasks

Follow the contracts in `design.md`. Run commands from the core repository root after `bun install --frozen-lockfile`. `$PV` is the absolute path of a new directory outside the repository; set it in every shell. `<base>` is the output of `git rev-parse HEAD` before the first edit. Commit each group with a Conventional Commit message (`git commit -s`), including its ticked boxes in this file.

## 1. Baseline

- [x] 1.1 Create `$PV/slow-log-reporter.mjs` from `design.md` and reproduce the failure before any edit with: `(cd reader-src && bun --bun x --no-install vitest run PromptEditor --reporter=default --reporter="$PV/slow-log-reporter.mjs")`. Done at `bbc3c7c`: the command failed in 16 of 45 runs, and `bun run test:frontend` without the slow reporter in 7 of 40. All 23 failures showed `EnvironmentTeardownError` and named `PromptEditor.test.ts`. The series differ widely; see "Measurements with a slow reporter" in `design.md`.

## 2. Tests and guard

- [ ] 2.1 Add `no-network.ts`, `no-network.test.ts` and the settings in `reader-src/vite.config.ts`, and delete the `enableAutoUnmount` call in `LlmSettingsPage.extra.test.ts`. This run and the one after task 2.2 are the direct proof of the change. Verify that `bun run test:frontend` exits 1, that `Unmocked network request` errors name at least `PromptEditor`, `PromptEditorPage`, `SettingsLayout` and `dynamic-widgets`, and that `no-network.test.ts`, `usePlugins.test.ts` and `LlmSettingsPage.extra.test.ts` pass.
- [ ] 2.2 Make the edits under "Edits to existing tests" and "Plugin settings page". Verify that `bun run test:frontend` passes with 1021 tests in 116 files. Then verify that nothing starts or prints later: append an `afterAll` hook to `no-network.ts` that replaces the `console` methods, waits five seconds and throws if one of them was called. Run `bun run test:frontend` again, confirm that it passes, and delete the hook.
- [ ] 2.3 Add the `AGENTS.md` line. Verify with `git diff --stat` that the group changed only the files named in `design.md`.
- [ ] 2.4 Before the commit, check the edit of `PluginSettingsPage.vue` in the container as described under "Plugin settings page" in `design.md`. Do not run `scripts/podman-build-run.sh`. Verify that leaving within 300 ms sends no validation request, that staying sends one, and that the server log and the browser console show no new errors. Show with the image of `<base>` that the same steps send a request there. Remove the containers and the `:c10` images afterwards.

## 3. Wording corrections

- [ ] 3.1 Correct the two comments and add the changelog entry. Verify that `git grep -nwi five -- writer/lib/chat-llm-fetch.ts tests/writer/lib/chat_llm_fetch_idle_test.ts` prints nothing, and compare the entry with the section 「後端外掛遷移至 Bun」 of `docs/plugin-dev/discovery-and-loading.md`.

## 4. Acceptance

- [ ] 4.1 Supporting check: run the command from 1.1 ten times. All ten exit 0. This alone proves little, because the unmodified code also had series without a failure.
- [ ] 4.2 Run the script under "Acceptance for an intermittent failure" in `design.md`, which alternates the unmodified base commit with the final code. The final code passes 50 of 50 runs of each command, and the control fails at least once for each command. Report both counts. If it prints `FAIL`, stop and report the log of that run. Do not start the series again, and do not change vitest settings to make it pass. If it prints `INCONCLUSIVE`, report that and do not claim the result for that command.
- [ ] 4.3 Prove that real failures still count. For each row, write the body to `reader-src/src/__tests__/zz-probe.test.ts`, use the clean environment (`env -i HOME PATH CI=true`), run `bun run test:frontend` and `bun run test:frontend:coverage`, and confirm that both exit 1 with the text shown. Delete the file afterwards.

  | Body | Expected text |
  | --- | --- |
  | `it("probe", () => { expect(1).toBe(2); });` | `Failed Tests 1` |
  | `it("probe", () => { void Promise.reject(new Error("probe rejection")); });` | `Unhandled Rejection`, `probe rejection` |
  | `it("probe", async () => { setTimeout(() => { throw new Error("probe exception"); }, 5); await new Promise((r) => setTimeout(r, 30)); });` | `Uncaught Exception`, `probe exception` |
  | `it("probe", () => { void fetch("/api/probe"); });` | `Unmocked network request: GET http://localhost:3000/api/probe` |
  | `afterAll(() => { void fetch("/api/late"); }); it("probe", () => {});` | `Unmocked network request: GET http://localhost:3000/api/late` |

- [ ] 4.4 Run `bun run typecheck && bun run build:reader && bun run test:coverage && bun run fmt:check && bun run lint`. All pass and the coverage gate stays at 85. `git diff --name-only <base>..HEAD -- package.json bun.lock .github` prints nothing. After the last commit `git status --short` is empty.

## Workflow follow-up

- Before the release, the maintainer reads the changelog entry as described under "Review" in `design.md`.
- Archive this change before `replace-deno-fmt-lint-with-biome` starts.
