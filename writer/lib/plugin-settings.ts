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
 * Companion service that owns the plugin-settings read / validate / write
 * pipeline. Extracted from {@link PluginManager} so the settings life-cycle
 * (defaults, previous-names migration, writeOnly masking, x-legacy
 * preservation, path-roots resolution, schema-version mismatch handling)
 * can be reasoned about independently of plugin discovery.
 *
 * This file is the thin orchestrator. The heavy lifting is delegated to:
 *  - {@link "./plugin-settings-validate.ts"} — the two-phase validation
 *    pipeline as a pure function.
 *  - {@link "./plugin-settings-helpers.ts"} — `applyPreviousNamesMigration`
 *    and `mergeXLegacy` helpers, shared by validate and the read path.
 *
 * Lifecycle: a single instance is created by `PluginManager` in its
 * constructor; it holds a *reference* to the live `#plugins` map owned by
 * the manager so it always reads current state without any sync step. The
 * service performs no plugin loading itself — it only consumes
 * already-discovered entries.
 */

import fs from "node:fs/promises";
import { dirname, join } from "node:path";
import { errorMessage, isNotFound } from "./errors.ts";
import { getHardcodedPathRoots, resolveDisplayRoots } from "./path-allowlist.ts";
import type { ValidationError } from "./schema-validator.ts";
import { createLogger } from "./logger.ts";
import { extractSchemaDefaults } from "./plugin-validators.ts";
import type { SettingsAudit } from "./plugin-settings-audit.ts";
import { applyPreviousNamesMigration } from "./plugin-settings-helpers.ts";
import {
  runValidateAndPrepare,
  type ValidateAndPrepareResult,
} from "./plugin-settings-validate.ts";
import { validate as validateSchema } from "./schema-validator.ts";
import type { PluginManifest } from "../types.ts";

const log = createLogger("plugin");

export type { ValidateAndPrepareResult };

/**
 * Minimal shape of a plugin entry consumed by the settings service.
 * Intentionally narrower than `PluginManager`'s internal `PluginEntry` so
 * the two modules do not become coupled via a shared structural type.
 */
export interface PluginSettingsEntry {
  readonly manifest: PluginManifest;
  readonly fallbackSettings?: true;
  /** Absent when the plugin has no usable `settingsSchema`. */
  readonly settingsAudit?: SettingsAudit;
}

export interface SettingsForResponse {
  settings: Record<string, unknown>;
  /** Evaluated before masking, even if the schema marks `enabled` write-only. */
  disabled: boolean;
  legacyWarnings: ValidationError[];
  schemaVersionMismatch: boolean;
  /** `true` when `config.json` exists but cannot be used; `settings` then holds the defaults. */
  unreadable: boolean;
}

/** The outcome of {@link PluginSettingsService.validateAndPrepare}. */
export interface PreparedSettings extends ValidateAndPrepareResult {
  /**
   * `true` when `config.json` exists but cannot be used. The saved values then count as missing,
   * so `finalSettings` must not be written.
   */
  unreadable: boolean;
}

/** `config.json` as read from disk. A missing file is a usable, empty configuration. */
type DiskConfig = { ok: true; config: Record<string, unknown> } | { ok: false };

/** Thrown instead of writing over a `config.json` whose content could not be read. */
export class PluginSettingsUnreadableError extends Error {
  override readonly name = "PluginSettingsUnreadableError";
  constructor(readonly configPath: string) {
    super(`The settings file ${configPath} exists but cannot be read as a JSON object`);
  }
}

/** The active built-in cannot claim a file that may belong to an external plugin. */
export class PluginSettingsAmbiguousOwnerError extends Error {
  override readonly name = "PluginSettingsAmbiguousOwnerError";
  constructor(name: string) {
    super(`Cannot determine which plugin owns the settings for ${name}`);
  }
}

export class PluginSettingsService {
  readonly #plugins: ReadonlyMap<string, PluginSettingsEntry>;
  readonly #playgroundDir: string;

  /**
   * @param plugins        Live map of discovered plugins (read-only view).
   * @param playgroundDir  Absolute path to the playground directory. The
   *                       project root used for `format: "path"` resolution
   *                       is computed as `dirname(playgroundDir)`.
   */
  constructor(plugins: ReadonlyMap<string, PluginSettingsEntry>, playgroundDir: string) {
    this.#plugins = plugins;
    this.#playgroundDir = playgroundDir;
  }

  hasSettingsSchema(name: string): boolean {
    const entry = this.#plugins.get(name);
    return !!entry?.manifest.settingsSchema;
  }

  /**
   * Returns the plugin's settingsSchema or null if none declared.
   */
  getSettingsSchema(name: string): Record<string, unknown> | null {
    const entry = this.#plugins.get(name);
    return (entry?.manifest.settingsSchema as Record<string, unknown>) ?? null;
  }

  /**
   * Read plugin settings from `playground/_plugins/<name>/config.json`.
   * Returns merged result of schema defaults + saved values, with
   * `x-previous-names` rename migration applied IN-MEMORY (the on-disk file
   * is not touched here). Used both by internal plugin code (via
   * `getSettings`) and as the basis of the HTTP GET response.
   *
   * NOTE: This method does NOT apply `writeOnly` masking. For HTTP response
   * shaping (mask + legacy warnings) use {@link getSettingsForResponse}.
   */
  async getSettings(name: string): Promise<Record<string, unknown>> {
    return (await this.#loadSettings(name)).settings;
  }

  /** {@link getSettings}, together with whether `config.json` had to be ignored. */
  async #loadSettings(
    name: string,
  ): Promise<{ settings: Record<string, unknown>; unreadable: boolean }> {
    const entry = this.#plugins.get(name);
    if (!entry) throw new Error(`Unknown plugin: ${name}`);

    const schema = entry.manifest.settingsSchema as Record<string, unknown> | undefined;
    const audit = entry.settingsAudit;

    const defaults = extractSchemaDefaults(schema);
    const disk = await this.#readDiskView(name, entry);

    if (entry.fallbackSettings) {
      if (disk.ok && disk.config.enabled === false) defaults.enabled = false;
      return { settings: defaults, unreadable: !disk.ok };
    }

    if (audit?.versionMismatch) {
      return { settings: defaults, unreadable: !disk.ok };
    }

    const saved = disk.ok ? disk.config : {};
    // Strip x-legacy from the in-memory view immediately — it must never
    // leak past this method.
    delete saved["x-legacy"];

    const renamed = applyPreviousNamesMigration(saved, audit);

    return { settings: { ...defaults, ...renamed }, unreadable: !disk.ok };
  }

  /**
   * GET-response shape: applies `x-previous-names` rename, masks `writeOnly`
   * fields with `null`, and computes `x-legacy-warnings` by validating the
   * in-memory (post-rename) value against the schema.
   *
   * Never modifies the on-disk file.
   */
  async getSettingsForResponse(name: string): Promise<SettingsForResponse> {
    const entry = this.#plugins.get(name);
    if (!entry) throw new Error(`Unknown plugin: ${name}`);
    const audit = entry.settingsAudit;
    const schema = entry.manifest.settingsSchema as Record<string, unknown> | undefined;

    const { settings: merged, unreadable } = await this.#loadSettings(name);

    const schemaVersionMismatch = audit?.versionMismatch === true;
    const disabled = merged.enabled === false;

    // Validate the post-rename payload to produce legacy warnings.
    let legacyWarnings: ValidationError[] = [];
    if (schema && !schemaVersionMismatch) {
      const roots = this.#getEffectivePathRootsForPlugin(name);
      const opts = roots
        ? {
            projectRoot: this.#projectRoot(),
            hardcodedPathRoots: roots.display,
            absolutePathRoots: roots.absolute,
          }
        : {};
      const { errors } = await validateSchema(schema, merged, opts);
      legacyWarnings = errors;
    }

    // Apply writeOnly masking AFTER validation.
    if (audit) {
      for (const k of audit.writeOnlyKeys) {
        if (k in merged) merged[k] = null;
      }
    }

    return { settings: merged, disabled, legacyWarnings, schemaVersionMismatch, unreadable };
  }

  /**
   * Save plugin settings to `playground/_plugins/<name>/config.json` after
   * running two-phase validation.
   *
   * The legacy substring contract (`"Settings validation failed: ..."`) is
   * preserved on `throw` so existing call sites that catch by substring keep
   * working until they migrate to the new structured envelope.
   *
   * @throws {PluginSettingsUnreadableError} When a file exists whose content cannot be read.
   */
  async saveSettings(name: string, settings: Record<string, unknown>): Promise<void> {
    this.#assertWritable(name);
    const result = await this.validateAndPrepare(name, settings);
    if (result.unreadable) throw new PluginSettingsUnreadableError(this.#configPath(name));
    if (result.errors.length > 0) {
      throw new Error(
        "Settings validation failed: " +
          result.errors.map((e) => `${e.path} ${e.keyword}`).join("; "),
      );
    }
    await this.commit(name, result.finalSettings);
  }

  /**
   * Two-phase validation + writeOnly short-circuit. Does not write to disk.
   * An unreadable file counts as empty; a caller that writes the result has
   * to check `unreadable`, because `null` could not be replaced by the saved
   * value. See {@link ValidateAndPrepareResult} for the envelope shape and
   * {@link "./plugin-settings-validate.ts"} for the algorithm.
   */
  async validateAndPrepare(name: string, body: Record<string, unknown>): Promise<PreparedSettings> {
    const start = performance.now();
    const entry = this.#plugins.get(name);
    if (!entry) throw new Error(`Unknown plugin: ${name}`);
    const audit = entry.settingsAudit;
    const schema = entry.manifest.settingsSchema as Record<string, unknown> | undefined;
    const disk = await this.#readDiskView(name, entry);
    const result = await runValidateAndPrepare(body, {
      name,
      schema,
      audit,
      fallbackSettings: entry.fallbackSettings,
      onDisk: disk.ok ? disk.config : {},
      projectRoot: this.#projectRoot(),
      pathRoots: this.#getEffectivePathRootsForPlugin(name),
      start,
    });
    return { ...result, unreadable: !disk.ok };
  }

  /**
   * Persist a validated settings object to disk. Caller is responsible for
   * having invoked {@link validateAndPrepare} first, and for not passing on
   * the settings of an `unreadable` result.
   *
   * @throws {PluginSettingsUnreadableError} When a file exists whose content cannot be read.
   */
  async commit(name: string, finalSettings: Record<string, unknown>): Promise<void> {
    this.#assertWritable(name);

    const configPath = this.#configPath(name);
    if (!(await this.#readDiskConfig(name)).ok) throw new PluginSettingsUnreadableError(configPath);
    await fs.mkdir(dirname(configPath), { recursive: true, mode: 0o775 });
    await fs.writeFile(configPath, JSON.stringify(finalSettings, null, 2) + "\n");
    log.debug("Plugin settings saved", { plugin: name });
  }

  /**
   * Rename a `config.json` that cannot be read, so that the plugin starts with its defaults and
   * the old content stays available next to the new file.
   *
   * @returns The new file name, or `null` when there was nothing to set aside.
   */
  async setAsideUnreadable(name: string): Promise<string | null> {
    this.#assertWritable(name);
    if ((await this.#readDiskConfig(name)).ok) return null;
    const configPath = this.#configPath(name);
    const backup = `config.json.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    try {
      await fs.rename(configPath, join(dirname(configPath), backup));
    } catch (err: unknown) {
      if (isNotFound(err)) return null; // Another request has just renamed it.
      throw err;
    }
    log.info("Unreadable plugin settings set aside", { plugin: name, backup });
    return backup;
  }

  /**
   * Returns the effective display + absolute path-root lists for a plugin
   * (used for `format: "path"` validation and the `schema-meta` endpoint).
   * Returns `null` for plugins without a `settingsSchema`.
   */
  getEffectivePathRoots(name: string): { display: string[]; absolute: string[] } | null {
    return this.#getEffectivePathRootsForPlugin(name);
  }

  /**
   * Returns the schema version (always `1` after auto-migration), `null` if
   * the plugin has no settingsSchema, or a special sentinel `-1` when the
   * version is mismatched (routes SHALL respond 409 in that case).
   */
  getSchemaVersion(name: string): number | null {
    const entry = this.#plugins.get(name);
    if (!entry?.manifest.settingsSchema) return null;
    const audit = entry.settingsAudit;
    if (audit?.versionMismatch) return -1;
    return 1;
  }

  /** Returns true if the plugin's `x-schema-version` is unsupported. */
  isSchemaVersionMismatch(name: string): boolean {
    return this.#plugins.get(name)?.settingsAudit?.versionMismatch === true;
  }

  /** Returns the project root used for `format: "path"` resolution. */
  #projectRoot(): string {
    return dirname(this.#playgroundDir);
  }

  #getEffectivePathRootsForPlugin(name: string): { display: string[]; absolute: string[] } | null {
    const entry = this.#plugins.get(name);
    if (!entry?.manifest.settingsSchema) return null;
    const display = getHardcodedPathRoots(name);
    const absolute = resolveDisplayRoots(display, this.#projectRoot());
    return { display, absolute };
  }

  #configPath(name: string): string {
    return join(this.#playgroundDir, "_plugins", name, "config.json");
  }

  #assertWritable(name: string): void {
    const entry = this.#plugins.get(name);
    if (!entry) throw new Error(`Unknown plugin: ${name}`);
    if (entry.fallbackSettings) throw new PluginSettingsAmbiguousOwnerError(name);
  }

  /** Project before migration, validation or merging. Only explicit disablement is shared. */
  async #readDiskView(name: string, entry: PluginSettingsEntry): Promise<DiskConfig> {
    const disk = await this.#readDiskConfig(name);
    if (!disk.ok || !entry.fallbackSettings) return disk;
    const disabled = Object.hasOwn(disk.config, "enabled") && disk.config.enabled === false;
    return { ok: true, config: disabled ? { enabled: false } : {} };
  }

  async #readDiskConfig(name: string): Promise<DiskConfig> {
    const configPath = this.#configPath(name);
    let raw: string;
    try {
      raw = await fs.readFile(configPath, "utf8");
    } catch (err: unknown) {
      if (isNotFound(err)) return { ok: true, config: {} };
      log.warn("Failed to read plugin config", { plugin: name, error: errorMessage(err) });
      return { ok: false };
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        return { ok: true, config: parsed as Record<string, unknown> };
      }
    } catch {
      // The message of the parser can quote the file, which may hold a password.
    }
    log.warn("Plugin config is no JSON object", { plugin: name, path: configPath });
    return { ok: false };
  }
}
