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
import { assert, assertEquals } from "@std/assert";
import { setAsideLastChapter } from "../../writer/lib/chapter-set-aside.ts";
import { makeTempDir, test } from "../_support/harness.ts";

const ROOT = join(import.meta.dirname!, "..", "..");

/** Starts the server for a data directory, and ends it as soon as it accepts requests. */
async function startOnce(dir: string, readerOnly: "0" | "1"): Promise<string> {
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
  return output;
}

test("only writable startup recovers owned work and isolates conflicts", async () => {
  const dir = await makeTempDir({ prefix: "server-start-" });
  const series = join(dir, "s");
  const broken = join(series, "broken");
  const legacy = join(series, "legacy");
  await fs.mkdir(join(legacy, "_resend"), { recursive: true });
  await fs.writeFile(join(legacy, "_resend", "002.md"), "manual");
  const stories = ["broken", "n", ".hidden"];
  for (const name of stories) {
    const story = join(series, name);
    await fs.mkdir(story);
    await fs.writeFile(join(story, "002.md"), `old ${name}`);
    const tx = await setAsideLastChapter(dir, "s", name);
    assert(tx);
    const file = await tx.open();
    await file.writeFile("partial");
    await file.close();
  }
  await fs.mkdir(join(broken, "_resend.discard"));

  const snapshot = async () => {
    const state: Record<string, unknown> = {};
    for (const root of [series, join(dir, ".hr-resend-v1")]) {
      for (const path of await fs.readdir(root, { recursive: true })) {
        const full = join(root, path);
        const stat = await fs.lstat(full);
        state[full] = [stat.ino, stat.nlink, stat.isFile() ? await fs.readFile(full, "hex") : null];
      }
    }
    return state;
  };
  const before = await snapshot();
  await startOnce(dir, "1");
  assertEquals(await snapshot(), before);

  const output = await startOnce(dir, "0");
  assert(output.includes("ERROR"));
  assertEquals(await fs.readFile(join(legacy, "_resend", "002.md"), "utf8"), "manual");
  assertEquals(await fs.readFile(join(broken, "002.md"), "utf8"), "partial");
  for (const name of ["n", ".hidden"]) {
    assertEquals(await fs.readFile(join(series, name, "002.md"), "utf8"), `old ${name}`);
  }
  await fs.rmdir(join(broken, "_resend.discard"));
  await startOnce(dir, "0");
  assertEquals(await fs.readFile(join(broken, "002.md"), "utf8"), "old broken");
});
