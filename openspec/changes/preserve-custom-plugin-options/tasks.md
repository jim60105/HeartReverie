# Tasks

Run commands from the core repository root in an isolated checkout. Use temporary synthetic data, stub every upstream request and keep real configuration, stories and sibling repositories out of the checks.

## 1. Restore manual input

- [ ] 1.1 Implement the open-list draft and Add/Enter routine in `reader-src/src/components/widgets/MultiSelectWidget.vue`. Extend `components/__tests__/widgets/dynamic-widgets.test.ts` for offline, loading and unlisted values, trim, duplicate prevention, IME Enter, no unintended form submit, removal and re-entry. Verify enum-only and non-remote widgets keep their restrictions.
- [ ] 1.2 Drive the parent form in `PluginSettingsPage.test.ts` with a mocked settings PUT and reload. Verify saved unknown choices and manually added strings persist in order through a refresh and unrelated edits; only deliberate removal deletes a value.

## 2. Separate automatic and manual requests

- [ ] 2.1 Extend `src/lib/widget-registry.ts`, `PluginSettingsPage.vue` and `components/__tests__/widgets/_mount-widget.ts` under `reader-src/` with readiness and saved/draft enablement. In `PluginSettingsPage.test.ts` verify no GET to an option URL during loading, failed load, disabled mount, remount, unsaved toggles or disabled action reload. Check save-to-enabled and absence of an enable switch.
- [ ] 2.2 Replace mount/revision loading in `widgets/useFieldOptions.ts` with design’s eligibility watcher. Add explicit non-submit fetch controls to `SelectWidget.vue`, `ComboboxWidget.vue` and `MultiSelectWidget.vue`. In dynamic widget tests assert one authenticated manual GET for only the requested URL, no intent header on automatic requests, no credential forwarding to foreign origins, abort or ignore stale answers and no edits lost on failure.
- [ ] 2.3 Document the exact `X-HeartReverie-Options-Intent: manual` contract and disabled proxy empty result in `docs/plugin-dev/settings.md`. Update `docs/author/plugin-settings.md` for offline additions and explicit fetching. Match examples to mocked requests without using any external plugin code.

- [ ] 2.4 In `dynamic-widgets.test.ts` mock a redirecting endpoint for each request path. Verify redirect refusal, no second hop or leaked headers, and an unchanged selection with an inline fetch error.

## 3. Integration checks

- [ ] 3.1 Run `(cd reader-src && bun --no-env-file --bun x --no-install vitest run dynamic-widgets.test.ts PluginSettingsPage.test.ts widget-registry.test.ts)` and `bun run build:reader`; expect all to pass with no live requests.
- [ ] 3.2 Run `bun run fmt` and `bun run lint` per core implementation rules; expect no lint errors and keep changes scoped.
