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

// Runs `vue-tsc` on Bun, with the same arguments.
//
// vue-tsc patches `fs.readFileSync` while it requires the TypeScript compiler,
// to add support for `.vue` files to its source. Node's `require` reads through
// that function, Bun's does not: the plain compiler runs, sees no `.vue` file
// and reports success. This script loads the compiler the way Node does, and
// fails when the patch did not arrive.

import fs from "node:fs";
import { createRequire } from "node:module";
import process from "node:process";

const require = createRequire(import.meta.url);
const loadJs = require.extensions[".js"]!;
let patched = false;

require.extensions[".js"] = (module, filename) => {
  if (!/[\\/]typescript[\\/]lib[\\/]tsc\.js$/.test(filename)) return loadJs(module, filename);
  const source = fs.readFileSync(filename, "utf8");
  patched = source.includes("proxyCreateProgram");
  (module as NodeJS.Module & { _compile(source: string, filename: string): void })._compile(
    source,
    filename,
  );
};

// The compiler ends the process by itself, so this cannot be checked after it.
process.on("exit", () => {
  if (patched) return;
  console.error("vue-tsc started without support for .vue files; nothing was checked.");
  process.exitCode = 1;
});

require("vue-tsc").run();
