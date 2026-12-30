# Tasks

Run commands from the core repository root in an isolated checkout. Use temporary synthetic data, stub every upstream request and keep real configuration, stories and sibling repositories out of the checks.

## 1. Distinguish strip rules

- [x] 1.1 Extend `tests/writer/lib/template_tags_test.ts` and `reader-src/src/composables/__tests__/usePlugins.test.ts` with the mixed-case and multiline corpus in design. Assert independent flags, all matches, surviving near misses, invalid siblings, named references and separation of prompt and display. Use behavioral output, never source or shipped fixture snapshots.
- [x] 1.2 Run `bun test --no-env-file --isolate ./tests/writer/lib/template_tags_test.ts` and `(cd reader-src && bun --no-env-file --bun x --no-install vitest run usePlugins.test.ts)`; expect pass with mocked discovery and no real services.

## 2. Compare actual outbound bodies

- [ ] 2.0 Put the mixed-case, multiline and display-only corpus in the retained prior chapter of each history-bearing case below. Assert against the actual serialized ordinary, continue and resend bodies that the flagged match disappears, a case or newline near miss survives and the display-only sentinel remains. Include the selected synthetic default as well as custom prompt cases.

- [ ] 2.1 Create `tests/writer/routes/outbound_prompt_test.ts` with the isolated app and provider-boundary recorder from design. Exercise ordinary preview and send with enabled and disabled synthetic plugins, on/off conditional sections, allowed filters, an override and reasoning/token options. Compare independently expected ordered roles and contents to preview, observation hook and parsed outbound JSON. Assert preview has no provider or filesystem side effects.
- [ ] 2.2 Add continue and resend snapshots including wrapper extraction, omitted or nonempty prefill, replacement exclusion, gap numbering and missing-story first send. Exercise HTTP and a correlated WS resend. Verify the file and final response agree with the captured mode, without introducing a preview write or querying a deployed server.
- [ ] 2.3 Run the paired cases with both explicit provider formats and forced auto fallback. Check both captured attempts, direct auto continue, metadata toggles and no unexpected requests. Restore temporary state after failure as well as success. Run `bun test --no-env-file --isolate ./tests/writer/routes/outbound_prompt_test.ts` and `bun run typecheck`; expect pass. Treat differences as regressions and keep the independent oracle intact.
- [ ] 2.4 Run `bun run fmt` and `bun run lint` per core implementation rules; expect no lint errors and keep changes scoped.
