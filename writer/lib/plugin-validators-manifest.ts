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
 * Type check for the fields of a plugin manifest that the server uses without
 * a check of its own. The other fields either have their own validator or are
 * only passed on as written.
 */

import { createLogger } from "./logger.ts";
import type { PluginManifest } from "../types.ts";

const log = createLogger("plugin");

const isString = (value: unknown): boolean => typeof value === "string";
/** `null` counts as absent. */
const isOptionalString = (value: unknown): boolean => value == null || isString(value);

function isListOf(value: unknown, isEntry: (entry: Record<string, unknown>) => boolean): boolean {
  return (
    value == null ||
    (Array.isArray(value) &&
      value.every(
        (entry) =>
          typeof entry === "object" && entry !== null && !Array.isArray(entry) && isEntry(entry),
      ))
  );
}

const CHECKS: Partial<Record<keyof PluginManifest, [expected: string, (v: unknown) => boolean]>> = {
  backendModule: ["a string", isOptionalString],
  frontendModule: ["a string", isOptionalString],
  promptFragments: [
    "an array of objects whose 'file' and 'variable' are strings",
    (value) => isListOf(value, (e) => isOptionalString(e.file) && isOptionalString(e.variable)),
  ],
  parameters: [
    "an array of objects with a string 'name'",
    (value) => isListOf(value, (e) => isString(e.name)),
  ],
};

/**
 * Checks the types of the fields above and logs an error for every wrong one.
 *
 * @returns Whether the plugin can be loaded.
 */
export function validateManifestTypes(manifest: PluginManifest, pluginDir: string): boolean {
  let valid = true;
  for (const [field, [expected, check]] of Object.entries(CHECKS)) {
    if (check(manifest[field as keyof PluginManifest])) continue;
    log.error(`Plugin manifest '${field}' must be ${expected} — skipping plugin`, {
      plugin: manifest.name,
      dir: pluginDir,
    });
    valid = false;
  }
  return valid;
}
