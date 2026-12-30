# Tasks

Run commands from the core repository root in an isolated checkout. Use temporary synthetic data, stub every upstream request and keep real configuration, stories and sibling repositories out of the checks.

## 1. Bind settings to the surviving entry

- [ ] 1.1 Mark same-name built-ins before any external parse failure in `writer/lib/plugin-loader.ts` and retain the flag through `refuse` and `PluginManager` fallback. In `tests/writer/lib/plugin-manager_refusal_test.ts` cover malformed manifests, invalid hooks, unsafe fragments, import and registration failure. Verify a built-in reading settings during registration already sees the isolated view; successful overrides and unrelated names stay unchanged.
- [ ] 1.2 Use the single disk-view projection for loading and validation in `plugin-settings.ts`. Update the ambiguous ownership cases in `plugin-manager-schema-load.test.ts` while retaining normal masking, previous-name and schema-version tests. Verify nested, overlapping, aliased, unknown and write-only sentinels never reach built-in callbacks, even without an external schema. Check boolean false survives; missing, string and true values must not override defaults.
- [ ] 1.3 Run `bun test --no-env-file --isolate ./tests/writer/lib/plugin-manager_refusal_test.ts ./tests/writer/lib/plugin-manager-schema-load.test.ts -t "a built-in plugin stays loaded|settings follow the manifest"` with synthetic fixtures only. Expect both refusal and schema groups to pass.

- [ ] 1.4 In `plugin-manager_refusal_test.ts` inject an external directory enumeration permission error, then a successful restart. Verify protected defaults and explicit false on failure, no shared writes, and normal ownership after discovery. Contrast an absent external root.

## 2. Protect responses and storage

- [ ] 2.1 Guard direct `saveSettings`, `commit` and `setAsideUnreadable`, expose the flag through `plugin-manager.ts` and map conflict precedence in `writer/routes/plugin-settings.ts` and `plugins.ts`. In `plugin-settings-file_test.ts` and `plugins_test.ts` inspect list, GET, metadata, validation, PUT and set-aside including no-schema, unreadable and reader-only cases. Verify action visibility respects explicit false.
- [ ] 2.2 Assert no sentinel in responses, warning payloads, registration callbacks or captured logs. Compare file bytes and directory contents after failed writes and during later successful external load. Verify direct plugin saves cannot bypass the barrier. Document `plugin-settings:ambiguous-owner`, safe defaults and repair guidance in `docs/plugin-dev/settings.md` and `docs/author/plugin-settings.md`.

## 3. Integration checks

- [ ] 3.1 Run `bun test --no-env-file --isolate ./tests/writer/lib/plugin-settings-io.test.ts ./tests/writer/routes/plugin-settings-file_test.ts ./tests/writer/routes/plugins_test.ts ./tests/writer/routes/plugin-settings-routes.test.ts` and `bun run typecheck`; expect pass.
- [ ] 3.2 Run `bun run fmt` and `bun run lint` per core implementation rules; expect no lint errors and keep changes scoped.
