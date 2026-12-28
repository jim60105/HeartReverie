# Design

## Context

`scripts/serve.sh` sets `PROJECT_DIR="$HOME/repos/HeartReverie"` and `PLUGINS_DIR="$HOME/repos/HeartReverie_Plugins"` and exports `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` unconditionally. `podman-build-run.sh`, `serve-docs.sh` and `sync-playground.sh` already derive their paths from their own location, and `sync-playground.sh` respects `PLAYGROUND_DIR`. Only `serve.sh` needs the path change.

The server logs `Plugins loaded` and `HTTP server listening on …`. The filter `Loaded|listening` in `podman-build-run.sh` therefore matches only the second line.

Checked with a local image and rootless Podman: the present `podman run` of `README.md` fails with `lstat playground: no such file or directory`, then with `EACCES: permission denied, mkdir '/app/playground/_plugins'`. The form of `docs/self-host/installation.md` works.

## Goals / Non-Goals

**Goals:** commands that work from any checkout and as a rootless user.

**Non-Goals:**

- Reading `.env` in `serve.sh`. The script exports its defaults before the server loads `.env`, so the four variables in `.env` have no effect there. That is the present behaviour; this change documents it.
- `README.md` stays a container-only quick start for end users. Bun, the local installation and the longer explanation stay in `docs/`.
- The word 映像 in line 48 of `README.md` and in row 9 of `cli-scripts.md` belongs to `repair-docs-and-skill-links`.
- No change of the behaviour of `podman-build-run.sh` apart from the filter.

## Decisions

### `scripts/serve.sh`

Replace the lines from `readonly PROJECT_DIR=…` to `export PLUGIN_DIR=…` with:

```bash
# Resolve links, so that a link to this script still starts its own checkout.
SCRIPT_FILE="$(readlink -f -- "${BASH_SOURCE[0]}")"
PROJECT_DIR="$(dirname -- "$(dirname -- "$SCRIPT_FILE")")"
readonly SCRIPT_FILE PROJECT_DIR

export PORT="${1:-${PORT:-8080}}"
if [[ ! "$PORT" =~ ^[0-9]{1,5}$ ]] || (( 10#$PORT < 1 || 10#$PORT > 65535 )); then
    echo "❌ Invalid port number: $PORT (must be 1~65535)" >&2
    exit 1
fi

export PLAYGROUND_DIR="${PLAYGROUND_DIR:-${PROJECT_DIR}/playground}"
export READER_DIR="${READER_DIR:-${PROJECT_DIR}/reader-dist}"
export PLUGIN_DIR="${PLUGIN_DIR:-$(dirname -- "$PROJECT_DIR")/HeartReverie_Plugins}"
```

In the check for missing plugin packages below, replace `${PLUGINS_DIR}` with `${PLUGIN_DIR}` (three times). Everything else stays: `umask 0002`, the messages, the checks for `bun` and `node_modules`, and the last line.

In the usage comment, change the port line, add the environment block and one example:

```bash
#   port  Port number to listen on (default: $PORT, then 8080)
#
# Environment (absolute paths; the script changes to the checkout first):
#   PLAYGROUND_DIR  Story data        (default: <checkout>/playground)
#   READER_DIR      Built frontend    (default: <checkout>/reader-dist)
#   PLUGIN_DIR      External plugins
#                   (default: HeartReverie_Plugins beside the checkout)
#
# Examples:
#   …
#   PLUGIN_DIR=/srv/plugins ./scripts/serve.sh
```

The fixed path of today works through a link such as `~/.local/bin/serve`, so the script resolves links to keep that. The absolute path also keeps `CDPATH` out of the lookup. The pattern allows five digits, because `10#$PORT` wraps at 64 bits and would accept 18446744073709559696 as 8080.

An empty variable counts as unset, as in `sync-playground.sh`. A sibling directory that does not exist is no error; the server then loads the built-in plugins only.

### Other scripts

- `scripts/podman-build-run.sh`: `grep -E "Plugins loaded|listening"`.
- `git update-index --chmod=+x scripts/serve-docs.sh scripts/sync-playground.sh` together with `chmod +x` on both files.

### Test

Add `scripts/__tests__/shell-scripts_test.ts`. It copies the script into a temporary checkout with another name and puts a stub `bun` first in `PATH`, so no server starts.

```ts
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
```

### Documentation

`README.md`, the command block under 「🚀 快速開始」: insert `mkdir -p playground` as its own line before `podman run`, and `  --userns=keep-id:uid=1000,gid=1000 \` after the `-p` line. Add one sentence below the block:

> 以非 root 使用者執行 Podman 時，容器需要 `--userns` 這一行才能寫入 `playground/`；以 root 執行 Podman 或使用 Docker 時，請移除這一行。

`AGENTS.md`, project tree:

```
  serve.sh                # Dev startup script (sets umask 0002, execs bun)
```

`AGENTS.md`, "Running the Server", the paragraph that begins with `./scripts/serve.sh [port]`:

> `./scripts/serve.sh [port]` starts the same server with `umask 0002` and loads the external plugins of `HeartReverie_Plugins` beside the checkout. `PORT`, `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` from the calling environment win over its defaults. The same names in `.env` have no effect here, because the script exports its defaults before the server reads the file.

`docs/contributing/cli-scripts.md`, row `serve.sh`, third column:

> 以 Bun 啟動後端服務於 `localhost:8080`，可用參數或環境變數 `PORT` 指定其他連接埠。預設載入主專案同一層的 `HeartReverie_Plugins`；要改用其他目錄時，請在執行前以絕對路徑設定環境變數 `PLUGIN_DIR`、`PLAYGROUND_DIR` 或 `READER_DIR`。這四個變數寫在 `.env` 裡不會影響此腳本

## Review

Human-reviewed: the Chinese sentence in `README.md` and the row in `cli-scripts.md`. The implementing agent checks them against the skills `writing-style-guideline` and `chinese-content-writing-guideline`.

## Risks / Trade-offs

- [A shell that exports `PORT` for another program now changes the port] → the script prints the URL it uses.
- [In a linked worktree the sibling plugin checkout is missing] → the server starts with the built-in plugins; set `PLUGIN_DIR` to load others.
