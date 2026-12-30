# Design

## Context

`PluginLoader.scanDir` skips rejected manifests before populating `#replaced`. Later fragment or backend failures use `PluginLoader.refuse`. `PluginSettingsService.#loadSettings` spreads the entire saved object over defaults, while `validateAndPrepare` reads disk again independently. Applying the built-in audit after that merge cannot identify an external secret, even if a key exists in both schemas.

## Goals / Non-Goals

Handle startup refusal of an observed external candidate with the same directory name as a built-in. Preserve the loaded manifest and existing successful override behavior. No migration, deletion, separate fallback store, changes to other plugins or recovery of arbitrary provenance after an external directory has disappeared. A `registerRoutes` failure that only disables routes does not switch the active manifest.

## Decisions

### Track candidate identity

If a configured external root cannot be enumerated for a non-ENOENT reason, candidate identity is unknown. In `PluginLoader.scanDir` isolate every existing built-in entry for that scan before returning, log the discovery failure without settings data and allow normal discovery on the next start. No external root, or a root confirmed absent, keeps ordinary built-in behavior.

Add `fallbackSettings?: true` to the built-in entry view in `writer/lib/plugin-loader.ts` and `plugin-settings.ts`. When scanning an external directory, mark the existing built-in entry for that exact directory name before `parseManifestFile` or any early return, including invalid names inside the manifest, bad hooks and malformed files. Only mark actual same-name candidates. Keep that marked entry in `#replaced`; a valid external entry never inherits it. `refuse` must restore the marked built-in before any fallback registration calls `getSettings`. Keep `plugin-manager.ts` fragment validation, registration staging, removal when both fail and the active schema audit. Do not merge schema metadata from a refused plugin.

### Safe view and write barrier

In `PluginSettingsService` create one disk-view helper for `#loadSettings` and `validateAndPrepare`. Read via `#readDiskConfig` without logging raw input. For a marked fallback return only `{ enabled: false }` for an own boolean false, otherwise `{}`. Apply that override after extracting built-in defaults, even with version mismatch or no usable schema. Never run previous-name mapping, legacy warnings, validation, write-only null recovery or default merging against the external object. Preserve the unreadable flag. Apply normal masking to the safe view, including the schema-mismatch response. Unknown keys, nested objects and same-spelling saved fields have no proof of ownership. An allowlist based on built-in field names would still reuse a secret.

Expose the flag through `PluginManager` for `writer/routes/plugin-settings.ts` and `plugins.ts`. Preserve auth, reader-only 404 and no-schema settings-route 404. GET settings and `/api/plugins` return only the safe masked view; for a fallback without a schema the plugin list must still convey `enabled: false` when present. Validation uses only submitted values and the isolated saved view; no warnings containing disk values. Keep unreadable GET/PUT priority. For a readable or missing shared file, reject fallback PUT with 409 Problem Details `type: "plugin-settings:ambiguous-owner"`. Refuse set-aside with that conflict even when unreadable. Guard `saveSettings`, `commit` and `setAsideUnreadable` directly with a typed error so plugin route helpers cannot bypass HTTP checks. No disk writes, renames, or successful change broadcast. Leave schema and schema-meta sourced from the loaded built-in. Restore normal access when the external plugin loads successfully on a subsequent start.

## Risks / Trade-offs

The conservative view can hide legitimate built-in preferences while a collision persists. Document how to back up the file and repair the rejected plugin before saving. This avoids guessing ownership or erasing settings through an apparently valid replacement PUT.
