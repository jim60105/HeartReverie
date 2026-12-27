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

// Lets plugin backends keep Deno's `jsr:` and `npm:` import specifiers on Bun,
// which resolves neither `jsr:` nor `npm:` with a version. Both are mapped to
// installed packages: the version in the specifier is ignored, and nothing is
// downloaded.

import { dirname } from "node:path";
import { errorMessage } from "../lib/errors.ts";

interface PluginBuilder {
  onResolve(
    options: { filter: RegExp; namespace: string },
    callback: (args: { readonly path: string; readonly importer: string }) => { path: string },
  ): void;
}

// Declares only what this file uses, so it compiles without Bun's own types.
declare const Bun: {
  plugin(options: { name: string; setup(build: PluginBuilder): void }): void;
  resolveSync(specifier: string, parent: string): string;
};

let installed = false;

/** Finds the installed file for a specifier without its scheme. */
function resolveInstalled(path: string, importer: string, coreRoot: string): string {
  // "@std/yaml@^1.0.5/parse" becomes "@std/yaml/parse". Deno also accepts a
  // slash after the scheme.
  const packagePath = path.replace(/^\/?((?:@[^/]+\/)?[^/@]+)(?:@[^/]+)?/, "$1");
  try {
    return Bun.resolveSync(packagePath, dirname(importer));
  } catch {
    // The plugin has no copy of its own.
    return Bun.resolveSync(packagePath, coreRoot);
  }
}

/**
 * Registers the resolver. `coreRoot` is the directory whose packages are used
 * when the importing plugin has no copy of its own. Does nothing on Deno, and
 * nothing when it is called again.
 */
export function installLegacySpecifiers(coreRoot: string): void {
  if (installed || !("Bun" in globalThis)) return;
  installed = true;
  Bun.plugin({
    name: "legacy-specifiers",
    setup(build) {
      // A filter such as /^jsr:/ in the default namespace never matches.
      for (const namespace of ["jsr", "npm"]) {
        build.onResolve({ filter: /.*/, namespace }, ({ path, importer }) => {
          try {
            return { path: resolveInstalled(path, importer, coreRoot) };
          } catch (err: unknown) {
            throw new Error(
              `Cannot resolve "${namespace}:${path}" imported from ${importer} ` +
                `(${errorMessage(err)}). Run \`bun install\` in the plugin directory.`,
              { cause: err },
            );
          }
        });
      }
    },
  });
}
