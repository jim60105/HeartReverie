// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// Test harness for the backend: Bun's test runner plus nested steps, helpers
// for temporary directories, and child processes.

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { closeSync, fstatSync, lstatSync, mkdtempSync, openSync, realpathSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { sep } from "node:path";
import process from "node:process";
import { afterAll, test as bunTest } from "bun:test";

export interface TestContext {
  readonly name: string;
  /** Runs a nested step and resolves to whether it passed. Await every call. */
  step(name: string, fn: (t: TestContext) => void | Promise<void>): Promise<boolean>;
}

export type TestFn = (t: TestContext) => void | Promise<void>;

export interface TestDefinition {
  readonly name: string;
  readonly fn: TestFn;
  readonly ignore?: boolean;
}

interface TestFunction {
  (name: string, fn: TestFn): void;
  (name: string, options: Omit<TestDefinition, "name" | "fn">, fn: TestFn): void;
  (definition: Omit<TestDefinition, "fn">, fn: TestFn): void;
  (definition: TestDefinition): void;
}

const TIMEOUT_MS = 60_000;

interface StepFailure {
  readonly path: string;
  readonly error: unknown;
}

/**
 * Runs `fn` with a context whose steps are queued, so an unawaited step still
 * runs in order and still counts. Do not start a step on an outer context from
 * inside a step: awaiting it waits for itself until the test times out.
 */
async function runBody(path: string, name: string, fn: TestFn, failures: StepFailure[]) {
  let queue: Promise<unknown> = Promise.resolve();
  const context: TestContext = {
    name,
    step(stepName, stepFn) {
      const stepPath = `${path} > ${stepName}`;
      const result = queue.then(async () => {
        const before = failures.length;
        try {
          await runBody(stepPath, stepName, stepFn, failures);
        } catch (error) {
          failures.push({ path: stepPath, error });
        }
        return failures.length === before;
      });
      queue = result;
      return result;
    },
  };
  try {
    await fn(context);
  } finally {
    await queue;
  }
}

async function runTest(name: string, fn: TestFn) {
  const failures: StepFailure[] = [];
  try {
    await runBody(name, name, fn, failures);
  } catch (error) {
    if (failures.length === 0) throw error;
    failures.push({ path: name, error });
  }
  if (failures.length > 0) {
    const list = failures.map(({ path, error }) => `  ${path}: ${error}`).join("\n");
    const message = `${failures.length} failure(s):\n${list}`;
    // Bun prints the inner errors of an AggregateError but not its message.
    console.error(message);
    throw new AggregateError(
      failures.map(({ error }) => error),
      message,
    );
  }
}

export const test: TestFunction = (
  first: string | Partial<TestDefinition>,
  second?: Partial<TestDefinition> | TestFn,
  third?: TestFn,
) => {
  const definition = {
    ...(typeof first === "string" ? { name: first } : first),
    ...(typeof second === "function" ? { fn: second } : second),
    ...(third && { fn: third }),
  } as TestDefinition;
  const { name, fn, ignore } = definition;
  const register = ignore ? bunTest.skip : bunTest;
  register(name, () => runTest(name, fn), TIMEOUT_MS);
};

// Not `join()`: it would drop the separator for an empty prefix.
const tempPrefix = (prefix = "test-") => `${tmpdir()}${sep}${prefix}`;

/**
 * The directories to remove, by path. Each one stays open, so that the file system cannot give its
 * inode number to another file or directory.
 */
const tempDirs = new Map<string, number>();

/** Whether the directory at `path` is still the one that is open as `fd`. */
function isSameDirectory(path: string, fd: number): boolean {
  const found = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  const created = fstatSync(fd, { bigint: true });
  return found?.dev === created.dev && found.ino === created.ino;
}

// Runs once per test file, because `bun test --isolate` loads this module for each of them.
afterAll(async () => {
  const errors: unknown[] = [];
  for (const [dir, fd] of tempDirs) {
    try {
      // Leave alone what a test has put in the place of the directory.
      if (isSameDirectory(dir, fd)) await fs.rm(dir, { recursive: true });
    } catch (error) {
      errors.push(error);
    } finally {
      closeSync(fd);
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, "temporary directories remain");
});

/** Creates a new directory, which is removed after the last test of the file. */
export function makeTempDirSync(options?: { prefix?: string }): string {
  const dir = mkdtempSync(tempPrefix(options?.prefix));
  // The real path stays right when a test changes the working directory or a link in `TMPDIR`.
  const path = realpathSync(dir);
  tempDirs.set(path, openSync(path, "r"));
  return dir;
}

/** Like {@link makeTempDirSync}. Nothing can change `TMPDIR` before the directory is recorded. */
export async function makeTempDir(options?: { prefix?: string }): Promise<string> {
  return makeTempDirSync(options);
}

export interface ScriptResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Runs a script with Bun. `env` is added to the inherited environment. The
 * script may be outside the repository and still import from it.
 */
export function runScript(
  file: string,
  options: {
    args?: string[];
    cwd?: string;
    env?: Record<string, string>;
  } = {},
): Promise<ScriptResult> {
  const { args = [] } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--no-env-file", file, ...args], {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code, signal) => {
      resolve({ code: code ?? 128 + constants.signals[signal!], stdout, stderr });
    });
  });
}
