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

import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { assertEquals } from "@std/assert";
import { makeTempDir, test } from "../_support/harness.ts";

const ROOT = join(import.meta.dirname!, "..", "..");

/** Starts the server for a data directory, and ends it as soon as it accepts requests. */
async function startOnce(dir: string, readerOnly: "0" | "1"): Promise<void> {
  const child = spawn(process.execPath, ["--no-env-file", join(ROOT, "writer/server.ts")], {
    // The server reads `.env` from the working directory. It must not get the settings of a user.
    cwd: dir,
    env: {
      THEME_DIR: join(ROOT, "themes"),
      PLAYGROUND_DIR: dir,
      LOG_FILE: join(dir, "audit.jsonl"),
      LLM_LOG_FILE: join(dir, "llm.jsonl"),
      LOG_LEVEL: "info",
      PORT: "0", // Any free port.
      PASSPHRASE: "test-pass",
      HEARTREVERIE_READER_ONLY: readerOnly,
    },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
    killSignal: "SIGKILL",
  });
  const closed = once(child, "close");
  let output = "";
  const listening = new Promise<void>((resolve) => {
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8").on("data", (chunk: string) => {
        output += chunk;
        if (output.includes("HTTP server listening")) resolve();
      });
    }
  });
  try {
    await Promise.race([
      listening,
      closed.then(() => {
        throw new Error(`the server ended: ${output}`);
      }),
    ]);
  } finally {
    child.kill("SIGKILL");
    await closed;
  }
}

test("the start restores the chapter of an interrupted resend", async () => {
  const dir = await makeTempDir({ prefix: "server-start-" });
  const story = join(dir, "s", "n");
  await fs.mkdir(join(story, "_resend"), { recursive: true });
  await fs.writeFile(join(story, "_resend", "002.md"), "old");
  await fs.writeFile(join(story, "002.md"), "partial");

  await startOnce(dir, "1");
  assertEquals((await fs.readdir(story)).sort(), ["002.md", "_resend"]);

  await startOnce(dir, "0");
  assertEquals(await fs.readdir(story), ["002.md"]);
  assertEquals(await fs.readFile(join(story, "002.md"), "utf8"), "old");
});
