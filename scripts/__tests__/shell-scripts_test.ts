// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import { delimiter, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { assertEquals, assertMatch } from "@std/assert";
import { makeTempDir, test } from "../../tests/_support/harness.ts";

const SCRIPTS = fileURLToPath(new URL("..", import.meta.url));
const PATHS = ["PORT", "PLAYGROUND_DIR", "READER_DIR", "PLUGIN_DIR"];

/** Creates a checkout that holds one script, and a `bin` directory with stubs. */
async function makeCheckout(script: string, stubs: Record<string, string>) {
  const root = await fs.realpath(await makeTempDir({ prefix: "shell-scripts-" }));
  const project = join(root, "some-name");
  await fs.mkdir(join(project, "scripts"), { recursive: true });
  await fs.mkdir(join(project, "node_modules"));
  await fs.copyFile(join(SCRIPTS, script), join(project, "scripts", script));
  await fs.mkdir(join(root, "bin"));
  for (const [name, body] of Object.entries(stubs)) {
    await fs.writeFile(join(root, "bin", name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  }
  const file = join(project, "scripts", script);
  const run = (env: Record<string, string> = {}, args: string[] = [], path = file) => {
    const inherited = Object.entries(process.env).filter(([name]) => !PATHS.includes(name));
    return spawnSync("bash", [path, ...args], {
      cwd: root,
      encoding: "utf8",
      timeout: 10_000,
      env: {
        ...Object.fromEntries(inherited),
        PATH: `${join(root, "bin")}${delimiter}${process.env.PATH}`,
        ...env,
      },
    });
  };
  return { root, project, file, run };
}

test("serve.sh starts the checkout it belongs to", async (t) => {
  const { root, project, file, run } = await makeCheckout("serve.sh", {
    bun: `printf '%s\\n' "$PWD" "$PORT" "$PLAYGROUND_DIR" "$READER_DIR" "$PLUGIN_DIR" >&2`,
  });
  const defaults = [
    project,
    "8080",
    join(project, "playground"),
    join(project, "reader-dist"),
    join(root, "HeartReverie_Plugins"),
  ];
  try {
    await t.step("defaults follow the location of the script", () => {
      assertEquals(run().stderr.trim().split("\n"), defaults);
    });

    await t.step("a link to the script starts the same checkout", async () => {
      const link = join(root, "bin", "serve");
      await fs.symlink(file, link);
      assertEquals(run({}, [], link).stderr.trim().split("\n"), defaults);
    });

    await t.step("empty variables count as unset", () => {
      const empty = Object.fromEntries(PATHS.map((name) => [name, ""]));
      assertEquals(run(empty).stderr.trim().split("\n"), defaults);
    });

    await t.step("values of the caller win", () => {
      const env = {
        PORT: "9001",
        PLAYGROUND_DIR: "/data/stories",
        READER_DIR: "/data/reader",
        PLUGIN_DIR: "/data/plugins",
      };
      assertEquals(run(env).stderr.trim().split("\n"), [project, ...Object.values(env)]);
      assertEquals(run(env, ["9002"]).stderr.trim().split("\n")[1], "9002");
    });

    await t.step("an invalid port stops the script", () => {
      for (const port of ["0", "70000", "abc", "18446744073709559696"]) {
        for (const result of [run({}, [port]), run({ PORT: port })]) {
          assertEquals(result.status, 1);
          assertMatch(result.stderr, new RegExp(`: ${port} `));
        }
      }
    });
  } finally {
    await fs.rm(root, { recursive: true });
  }
});

test("podman-build-run.sh keeps the paths and the port of the container", async () => {
  const { root, run } = await makeCheckout("podman-build-run.sh", {
    bun: "",
    sleep: "",
    podman: `case "$1" in
  run) printf '%s\\n' "$@" >"\${0%/*}/run-args" ;;
  logs) echo "Plugins loaded" ;;
esac`,
  });
  try {
    await fs.mkdir(join(root, "HeartReverie_Plugins"));
    assertEquals(run({ PORT: "9001" }).status, 0);
    const args = (await fs.readFile(join(root, "bin", "run-args"), "utf8")).split("\n");
    const env = args.filter((_, i) => args[i - 1] === "-e");
    assertEquals(env.map((entry) => entry.split("=")[0]).sort(), [...PATHS].sort());
    assertEquals(args.indexOf("--env-file") < args.indexOf("-e"), true);

    // The values must match the port and the directories that the script maps.
    const mapped = args.filter((_, i) => ["-p", "-v"].includes(args[i - 1] ?? ""));
    const targets = mapped.map((entry) => entry.split(":")[1]);
    for (const name of ["PORT", "PLAYGROUND_DIR", "PLUGIN_DIR"]) {
      const value = env.find((entry) => entry.startsWith(`${name}=`))?.split("=")[1];
      assertEquals(targets.includes(value), true, `${name}=${value}`);
    }
    // The frontend is part of the image and not mounted.
    assertEquals(env.includes("READER_DIR=/app/reader-dist"), true);
  } finally {
    await fs.rm(root, { recursive: true });
  }
});
