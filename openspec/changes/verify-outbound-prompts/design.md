# Design

## Context

`routes/prompt.ts` builds the ordinary preview. `story-prompt-builder.ts` separates history for continue and chat; resend shortens history under lock. `pre-llm-fetch` observes only the first planned attempt. `plugin-strip-tags.ts` scopes pattern flags while the reader compiles display patterns independently. A preview screenshot or a mocked builder cannot establish what reached the transport.

## Goals / Non-Goals

Clarify existing preview semantics and add regression coverage only. Do not create send modes, change flags, alter plugin activation, compare shipped prose, use real credentials or inspect real stories. A discrepancy against the specified mechanisms is a failed gate, never a reason to bless a snapshot.

## Decisions

### Isolated boundary test

Create `tests/writer/routes/outbound_prompt_test.ts` using `test` and `makeTempDir` from `tests/_support/harness.ts`, the authenticated `createApp` request pattern in `chat_test.ts` and the loopback WS adapter from `ws_test.ts` for one cross-transport resend. Use default `node:fs/promises` import. Configure temporary data, prompt, log and plugin roots before module initialization; use `runScript` with explicit synthetic environment if configuration was already imported. Disable file logging and real plugin discovery. Restore environment, global fetch, sockets and temporary state in `finally`. Fail any unexpected outbound URL. No real provider, credentials, container, sibling checkout or live startup script.

Instantiate real `HookDispatcher`, `PluginManager`, `createTemplateEngine`, `createStoryEngine`, `createSafePath` and route dependencies. Use a temporary custom prompt containing distinct system, user and assistant sentinels, previous-context iteration, optional named fragment and dynamic variable, a guarded absent variable and an allowed filter. Inject a deterministic synthetic plugin with `settingsSchema`, fragment and hook contributions. Use fresh identical snapshots for each mode and toggle. Save enabled and disabled states through authenticated settings PUT. Verify fragment and dynamic contributions disappear when disabled; keep manifest strip declarations independent of enabled state. Exercise a template conditional separately, and toggle reasoning omission and a token cap to separate message changes from request metadata.

Capture the serialized JSON on the provider-facing `globalThis.fetch` boundary using the `chat_test.ts` interception pattern and return synthetic protocol-correct SSE success, including final mark. Record `pre-llm-fetch` separately for diagnosis. Check route status, ordered `{ role, content }` pairs against an independently authored semantic expectation, and the file written. Cover explicit Chat Completions `messages`, Responses `input`, and auto with Responses 404 followed by Chat Completions; compare both attempts and isolate capability caches by synthetic model. Under auto, continue goes directly to Chat Completions. Assert preview makes no provider request or story change.

### Comparisons

* Ordinary preview and send use the same stored prompt, message, snapshot and settings. Compare ordered roles and contents directly with the outbound array, including adjacent-system coalescing, omission of empty sections, hook effects and absence of an extra trailing turn. Repeat with matching explicit overrides.
* Continue uses a last chapter with a user wrapper, excluded history and stripped assistant prefill. Compare the outgoing prefix with an ordinary preview of equivalent prior history and the extracted input using a template independent of chapter count. Check the final assistant turn separately and its omission for empty prefill with nonempty user input.
* Resend uses the new message and omits the old chapter. Compare with a separate prior-history preview where numbering matches. For a gap, assert the original N independently through a named fragment. Check first-round behavior from a missing directory. Never mutate the preview story to simulate recovery.
* Use synthetic mixed-case and multiline tags with plain names, `/.../`, `i`, `m`, `s`, optional `g`, repeated matches and invalid sibling entries. Verify positive removals and near misses that must survive, including display-only text in requests and prompt-only text on display. Extend `template_tags_test.ts` and reader `usePlugins.test.ts` with the same distinguishing inputs. Retain invalid-pattern warnings, named references and the frontend safety guard. No regex timing benchmarks.

## Risks / Trade-offs

A shared renderer can produce the same wrong output twice. Independent marker expectations plus actual POST body capture detect that failure. Isolate fallback cache, settings and generated chapters so one case cannot influence another.
