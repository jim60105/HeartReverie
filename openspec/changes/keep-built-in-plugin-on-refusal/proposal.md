# Proposal

## Why

An external plugin replaces the built-in plugin of the same name while the directories are read. When a later check refuses the external one, because of a prompt fragment or its backend module, neither of them is loaded. The user loses a feature that worked before, and the log only reports the failure of the external plugin.

## What Changes

- The built-in plugin stays loaded whenever the external plugin of its name is refused, at any point of the startup.
- If a prompt fragment or the backend module is the reason, a warning in the log names the plugin, the refused directory and the directory in use. A refused manifest has its own message, as before.
- When the built-in plugin cannot be loaded either, no plugin of the name is loaded, as before.

The new texts of `docs/` (Traditional Chinese) are human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-core`: registry and precedence of plugins; loading at startup; check of the prompt fragments; result of a failed consistency check of the hooks.
- `writer-backend`: result of a failed `register()`.

## Impact

`writer/lib/plugin-loader.ts`, `plugin-loader-staging.ts`, `plugin-manager.ts`, `plugin-prompt-vars.ts`, a new test file and four pages of the documentation. `PluginManager.validatePluginFragments()` is gone; only `init()` called it.

## Batch:

- depends-on: none

`protect-plugin-settings` edits other methods of `writer/lib/plugin-manager.ts` and another requirement of `plugin-core`. The changelog entries are part of `correct-error-and-passphrase-docs`.
