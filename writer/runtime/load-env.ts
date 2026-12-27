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

// Loads `.env` from the working directory when imported. Must be the first
// import of an entry point, because `writer/lib/config.ts` reads the
// environment while it loads. Variables that are already defined win.

import { readFileSync } from "node:fs";
import process from "node:process";
import { parseEnv } from "node:util";
import { isNotFound } from "../lib/errors.ts";

function readEnvFile(): string {
  try {
    return readFileSync(".env", "utf8");
  } catch (err: unknown) {
    if (isNotFound(err)) return "";
    throw err;
  }
}

// `parseEnv` may keep a leading byte-order mark as part of the first name.
const text = readEnvFile().replace(/^\uFEFF/, "");
for (const [key, value] of Object.entries(parseEnv(text))) {
  if (value !== undefined && process.env[key] === undefined) process.env[key] = value;
}
