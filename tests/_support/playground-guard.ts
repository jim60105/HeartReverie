// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// Keeps the tests away from the story data in `playground/`. `bunfig.toml` loads this module
// before every test file, so it runs before `writer/lib/config.ts` reads the environment.

import fs from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { afterAll } from "bun:test";
import { makeTempDirSync } from "./harness.ts";

// Child processes inherit these values. An empty log path turns the log file off.
process.env.PLAYGROUND_DIR = join(makeTempDirSync({ prefix: "test-data-" }), "playground");
process.env.LOG_FILE = "";
process.env.LLM_LOG_FILE = "";
delete process.env.PROMPT_FILE;

const PLAYGROUND = resolve(import.meta.dirname, "../../playground");
/** These functions take a path as their second argument, too. */
const TWO_PATHS: ReadonlySet<string> = new Set(["copyFile", "cp", "link", "rename", "symlink"]);

const refused: string[] = [];

function isInPlayground(path: unknown): boolean {
  if (typeof path !== "string" && !(path instanceof URL)) return false;
  const inner = relative(PLAYGROUND, resolve(path instanceof URL ? fileURLToPath(path) : path));
  return inner !== ".." && !inner.startsWith(`..${sep}`);
}

/** Returns the calls that were refused so far, and forgets them. */
export function takeRefusedCalls(): string[] {
  return refused.splice(0);
}

// Tests and server import this object, so replacing its functions covers them. Neither named
// imports nor child processes see the replacement.
const functions = fs as unknown as Record<string, unknown>;
for (const [name, original] of Object.entries(functions)) {
  if (typeof original !== "function") continue;
  functions[name] = (...args: unknown[]) => {
    const paths = args.slice(0, TWO_PATHS.has(name) ? 2 : 1).filter(isInPlayground);
    if (paths.length > 0) {
      const call = `fs.${name}(${paths.join(", ")})`;
      refused.push(call);
      return Promise.reject(new Error(`A test must not touch the story data: ${call}`));
    }
    return (original as (...args: unknown[]) => unknown).apply(fs, args);
  };
}

// The code under test may catch the error, so the file fails as well.
afterAll(() => {
  const calls = takeRefusedCalls();
  if (calls.length > 0) throw new Error(`A test touched the story data: ${calls.join(", ")}`);
});
