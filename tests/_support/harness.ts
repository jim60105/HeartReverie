// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// Test harness that runs the same backend test files on Deno and on Bun.
// Deno's own runner is used as is; on Bun, nested steps are emulated.

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { mkdtempSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { sep } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export interface TestContext {
  readonly name: string;
  /** Runs a nested step and resolves to whether it passed. Await every call. */
  step(name: string, fn: (t: TestContext) => void | Promise<void>): Promise<boolean>;
}

export type TestFn = (t: TestContext) => void | Promise<void>;

/** The sanitizer options only have an effect on Deno. */
export interface TestDefinition {
  readonly name: string;
  readonly fn: TestFn;
  readonly ignore?: boolean;
  readonly sanitizeOps?: boolean;
  readonly sanitizeResources?: boolean;
}

interface TestFunction {
  (name: string, fn: TestFn): void;
  (name: string, options: Omit<TestDefinition, "name" | "fn">, fn: TestFn): void;
  (definition: Omit<TestDefinition, "fn">, fn: TestFn): void;
  (definition: TestDefinition): void;
}

interface BunTestFunction {
  (name: string, fn: () => Promise<void>, timeoutMs: number): void;
  skip(name: string, fn: () => Promise<void>, timeoutMs: number): void;
}

// Only the part used here, so this file also compiles without Deno's types.
declare const Deno: { readonly test: TestFunction };

const onDeno = typeof Deno !== "undefined";
const TIMEOUT_MS = 60_000;
const DENO_CONFIG = fileURLToPath(new URL("../../deno.json", import.meta.url));

interface StepFailure {
  readonly path: string;
  readonly error: unknown;
}

/**
 * Runs `fn` with a context whose steps are queued, so an unawaited step still
 * runs in order and still counts. Deno stays the stricter runner: it rejects
 * unawaited steps, and steps started on an outer context from inside a step.
 * Awaiting such an outer step here waits for itself until the test times out.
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
    throw new AggregateError(failures.map(({ error }) => error), message);
  }
}

async function loadBunTest(): Promise<TestFunction> {
  // Built at run time so Deno never tries to resolve the specifier.
  const specifier = ["bun", "test"].join(":");
  const bunTest: BunTestFunction = (await import(specifier)).test;

  return (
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
}

// On Deno this is `Deno.test` itself, not a wrapper: a wrapper would make Deno
// report every test at the wrapper's line instead of the caller's.
export const test: TestFunction = onDeno ? Deno.test : await loadBunTest();

// Not `join()`: it would drop the separator for an empty prefix.
const tempPrefix = (prefix = "test-") => `${tmpdir()}${sep}${prefix}`;

/** Creates a new directory in the system's temporary directory. */
export function makeTempDir(options?: { prefix?: string }): Promise<string> {
  return fs.mkdtemp(tempPrefix(options?.prefix));
}

export function makeTempDirSync(options?: { prefix?: string }): string {
  return mkdtempSync(tempPrefix(options?.prefix));
}

export interface ScriptResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Runs a script with the current runtime. `env` is added to the inherited
 * environment. The script may be outside the repository and still import from it.
 * `denoFlags` replaces `-A` on Deno, to check the permissions of a task. It must
 * contain an `--allow-*` flag: without one, Deno's `spawn` adds `-A` by itself.
 */
export function runScript(
  file: string,
  options: {
    args?: string[];
    cwd?: string;
    env?: Record<string, string>;
    denoFlags?: string[];
  } = {},
): Promise<ScriptResult> {
  const { args = [], denoFlags = ["-A"] } = options;
  const runtimeArgs = onDeno ? ["run", ...denoFlags, `--config=${DENO_CONFIG}`] : ["--no-env-file"];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...runtimeArgs, file, ...args], {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => stdout += chunk);
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => stderr += chunk);
    child.on("error", reject);
    child.on("close", (code, signal) => {
      resolve({ code: code ?? 128 + constants.signals[signal!], stdout, stderr });
    });
  });
}
