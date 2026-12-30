// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
//
// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

/**
 * Plugin discovery + backend-module loader extracted from
 * {@link PluginManager}.
 *
 * Three operations live here:
 *
 * 1. {@link PluginLoader.scanDir} — walk a directory, parse each
 *    `plugin.json`, validate manifests, audit settings schemas, and
 *    populate the `#plugins` map that the manager owns. Idempotent for
 *    the same `(dir, source)` pair.
 *
 * 2. {@link PluginLoader.loadBackendModule} — dynamically import a
 *    plugin's backend module and call its `register()` export.
 *    Registration is **transactional**: hook calls are staged in a
 *    per-plugin buffer, validated against manifest declarations, and
 *    committed to the live {@link HookDispatcher} only when the plugin's
 *    full `register()` callback resolves successfully. On any failure
 *    (`register()` throws, declaration mismatch, invalid stage), any
 *    handler-event subscriptions opened during the failed call are torn
 *    down so the dispatcher retains no dangling references.
 *
 * 3. {@link PluginLoader.refuse} — remove a plugin from `#plugins`, and
 *    put back the built-in plugin that it replaced.
 *
 * The bulk of each operation is delegated to focused helper modules:
 *
 * - {@link "./plugin-loader-manifest.ts"} — `plugin.json` parsing +
 *   identity validation.
 * - {@link "./plugin-loader-staging.ts"} — transactional staging hooks +
 *   declare-vs-register verification.
 */

import fs from "node:fs/promises";
import type { Dirent } from "node:fs";
import { join, resolve } from "node:path";
import { errorCode, errorMessage, isNotFound } from "./errors.ts";
import { isPathContained } from "./path-safety.ts";
import { createLogger } from "./logger.ts";
import { HookDispatcher } from "./hooks.ts";
import {
  validateActionButtons,
  validateFrontendImports,
  validateFrontendStyles,
  validateHookDeclarations,
  validateManifestTypes,
} from "./plugin-validators.ts";
import { auditSettingsSchema, type SettingsAudit } from "./plugin-settings-audit.ts";
import { parseManifestFile } from "./plugin-loader-manifest.ts";
import {
  buildManifestHookMap,
  createStagingHooks,
  verifyHookDeclarationsMatch,
} from "./plugin-loader-staging.ts";
import type {
  ActionButtonDescriptor,
  DynamicVariableContext,
  PluginManifest,
  PluginRegisterContext,
  PluginRouteContext,
} from "../types.ts";

const log = createLogger("plugin");

export interface PluginEntry {
  readonly manifest: PluginManifest;
  readonly dir: string;
  readonly source: string;
  /** A same-name external candidate may own the shared settings file. */
  fallbackSettings?: true;
  readonly validatedStyles: string[];
  readonly validatedActionButtons: ActionButtonDescriptor[];
  /**
   * Normalized relative paths (forward-slash, no leading "./") of `.js`
   * files declared in `manifest.frontendImports`. The HTTP route serving
   * `/plugins/:plugin/:path{.+\.js}` uses this set, together with the
   * normalized `manifest.frontendModule`, as the exclusive allowlist of
   * files it will serve as executable JavaScript.
   */
  readonly validatedImports: string[];
  /** Absent when the plugin has no usable `settingsSchema`. */
  readonly settingsAudit?: SettingsAudit;
  registerRoutes?: (context: PluginRouteContext) => void | Promise<void>;
}

export type DynamicVarProvider = (
  context: DynamicVariableContext,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export type GetSettingsFn = (name: string) => Promise<Record<string, unknown>>;

/** Defensive: name must not contain path separators, NUL, or `..`. */
export function isValidPluginName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional NUL byte (\x00) rejection in plugin name validation
    !/\.\.|\x00|[/\\]/.test(name)
  );
}

/**
 * Encapsulates plugin manifest discovery and backend-module loading.
 *
 * Holds mutable references to the manager-owned state maps.
 */
export class PluginLoader {
  readonly #plugins: Map<string, PluginEntry>;
  readonly #hookDispatcher: HookDispatcher;
  readonly #dynamicVarProviders: Map<string, DynamicVarProvider>;
  readonly #getSettings: GetSettingsFn;
  /** Built-in plugins that an external plugin of the same name replaced while scanning. */
  readonly #replaced: Map<string, PluginEntry> = new Map();

  constructor(
    plugins: Map<string, PluginEntry>,
    hookDispatcher: HookDispatcher,
    dynamicVarProviders: Map<string, DynamicVarProvider>,
    getSettings: GetSettingsFn,
  ) {
    this.#plugins = plugins;
    this.#hookDispatcher = hookDispatcher;
    this.#dynamicVarProviders = dynamicVarProviders;
    this.#getSettings = getSettings;
  }

  /** Failed discovery leaves no built-in able to rule out a collision. */
  isolateBuiltinSettings(): void {
    for (const plugin of this.#plugins.values()) {
      if (plugin.source === "built-in") plugin.fallbackSettings = true;
    }
  }

  /**
   * Scan a directory for plugin subdirectories containing `plugin.json`.
   * Invalid / non-conforming manifests are skipped with a warn log and leave
   * a plugin of the same name as it was; valid plugins are inserted into
   * `#plugins`.
   */
  async scanDir(dir: string, source: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err: unknown) {
      if (isNotFound(err)) {
        // Directory doesn't exist yet — that's fine
        return;
      }
      if (source === "external") this.isolateBuiltinSettings();
      log.warn("Failed to read plugin directory", { dir, code: errorCode(err) });
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;

      // Even a missing or malformed manifest can leave settings behind.
      // #replaced retains this same entry for failures after the scan.
      const existing = this.#plugins.get(entry.name);
      const replacingBuiltin = source === "external" && existing?.source === "built-in";
      if (replacingBuiltin) existing.fallbackSettings = true;

      if (!isValidPluginName(entry.name)) {
        log.warn("Skipping plugin with invalid name", {
          name: entry.name,
          dir,
        });
        continue;
      }

      const pluginDir = join(dir, entry.name);
      const manifestPath = join(pluginDir, "plugin.json");

      const manifest = await parseManifestFile(
        pluginDir,
        manifestPath,
        entry.name,
        log,
        replacingBuiltin,
      );
      if (manifest === null) continue;

      // Refuse wrong field types and hook declarations
      if (!validateManifestTypes(manifest, pluginDir)) continue;
      if (!validateHookDeclarations(manifest, pluginDir)) continue;

      // Log override when external plugin replaces built-in
      if (existing) {
        log.warn("Plugin override", {
          plugin: manifest.name,
          source,
          overriddenDir: existing.dir,
        });
        this.#replaced.set(manifest.name, existing);
      }

      // Validate and normalize frontendStyles
      const validatedStyles = await validateFrontendStyles(manifest, pluginDir);

      // Validate and normalize frontendImports (allowlist for /plugins/:p/:path.js)
      const validatedImports = await validateFrontendImports(manifest, pluginDir);

      // Validate and normalize actionButtons
      const validatedActionButtons = validateActionButtons(manifest);

      // Validate settingsSchema if present
      let settingsAudit: SettingsAudit | undefined;
      if (manifest.settingsSchema !== undefined) {
        settingsAudit = auditSettingsSchema(manifest) ?? undefined;
        if (!settingsAudit) {
          // Audit rejected schema — strip it.
          (manifest as { settingsSchema?: unknown }).settingsSchema = undefined;
        }
      }

      this.#plugins.set(manifest.name, {
        manifest,
        dir: pluginDir,
        source,
        validatedStyles,
        validatedImports,
        validatedActionButtons,
        settingsAudit,
      });
    }
  }

  /**
   * Remove a plugin that a check after the scan refuses, and put the plugin that it replaced back
   * in its place.
   *
   * @returns The plugin that is registered under `name` again, if there is one.
   */
  refuse(name: string): PluginEntry | undefined {
    const replaced = this.#replaced.get(name);
    this.#replaced.delete(name);
    if (replaced) this.#plugins.set(name, replaced);
    else this.#plugins.delete(name);
    return replaced;
  }

  /**
   * Dynamically import a plugin's backend module and call its
   * `register()` (or default export). Transactional: a failure leaves no hook
   * handler, event subscription or dynamic variable provider behind. The
   * caller then has to {@link refuse} the plugin.
   *
   * @returns Whether the module was loaded.
   */
  async loadBackendModule(name: string, entry: PluginEntry): Promise<boolean> {
    const modulePath: string = resolve(entry.dir, entry.manifest.backendModule!);

    if (!isPathContained(entry.dir, modulePath)) {
      log.warn("Plugin backendModule escapes plugin directory — skipping", {
        plugin: name,
        path: modulePath,
      });
      return false;
    }

    // Hoisted so the failure path can tear down subscriptions even when the
    // plugin's register() threw partway through.
    const eventSubscriberUnsubs = new Set<() => void>();

    try {
      const mod = (await import("file://" + modulePath)) as Record<string, unknown>;
      const registerFn = mod.register || mod.default;

      if (typeof registerFn === "function") {
        const pluginLogger = createLogger("plugin", {
          baseData: { plugin: name },
        });
        const manifestHookMap = buildManifestHookMap(entry.manifest);
        const { hooks, staged, stagedStages } = createStagingHooks({
          pluginName: name,
          manifestHookMap,
          hookDispatcher: this.#hookDispatcher,
          eventSubscriberUnsubs,
        });
        const context: PluginRegisterContext = {
          hooks,
          logger: pluginLogger,
          getSettings: () => this.#getSettings(name),
        };
        await (registerFn as (ctx: PluginRegisterContext) => void | Promise<void>)(context);

        // Strict declare-vs-register cross-check for parallel-dispatch stages.
        verifyHookDeclarationsMatch(name, entry.manifest, stagedStages);

        // Commit: replay staged registrations into the live dispatcher.
        for (const s of staged) {
          this.#hookDispatcher.register(
            s.stage,
            s.handler,
            {
              priority: s.priority,
              parallel: s.parallel,
              readOnly: s.readOnly,
              concurrency: s.concurrency,
              dependsOn: s.dependsOn,
            },
            name,
            pluginLogger,
          );
        }
        log.debug("Plugin registered successfully", { plugin: name });
      }

      const hasDynVars = typeof mod.getDynamicVariables === "function";
      if (!registerFn && !hasDynVars) {
        log.warn("Plugin backend module has no register() or default export", {
          plugin: name,
        });
      }

      if (hasDynVars) {
        this.#dynamicVarProviders.set(name, mod.getDynamicVariables as DynamicVarProvider);
      }

      // Store registerRoutes function reference if exported
      if (typeof mod.registerRoutes === "function") {
        entry.registerRoutes = mod.registerRoutes as PluginEntry["registerRoutes"];
        log.debug("Plugin exports registerRoutes", { plugin: name });
      }
      return true;
    } catch (err: unknown) {
      log.error("Failed to load backend module", {
        plugin: name,
        // A failing override may quote settings it read during register().
        error: this.#replaced.has(name) ? "External override failed" : errorMessage(err),
      });
      // Tear down any handler-event subscriptions the plugin made during
      // its (now-failed) register() call so the dispatcher does not retain
      // dangling references for a plugin that isn't loaded.
      for (const u of eventSubscriberUnsubs) {
        try {
          u();
        } catch {
          /* ignore teardown errors */
        }
      }
      this.#dynamicVarProviders.delete(name);
      return false;
    }
  }
}
