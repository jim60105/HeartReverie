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

import fs from "node:fs/promises";
import { join } from "node:path";
import { assertEquals } from "@std/assert";
import { makeTempDir, runScript, test } from "../../_support/harness.ts";

const CORE = new URL("../../../writer/", import.meta.url).href;

// The first request gets no headers for ten seconds, the second one stalls for
// ten seconds in the middle of the body.
const CHILD = `
import process from "node:process";
import { performLlmFetch } from "${CORE}lib/chat-llm-fetch.ts";
import { createLogger } from "${CORE}lib/logger.ts";
import { serveHttp } from "${CORE}runtime/http.ts";

const silence = () => new Promise((resolve) => setTimeout(resolve, 10_000));
const encoder = new TextEncoder();
const server = serveHttp(async (req) => {
  if (req.url.endsWith("/headers")) {
    await silence();
    return new Response("first last");
  }
  return new Response(new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode("first "));
      await silence();
      controller.enqueue(encoder.encode("last"));
      controller.close();
    },
  }));
}, { port: 0 });

const log = createLogger("llm");
const bodies = await Promise.all(["headers", "body"].map(async (path) => {
  const response = await performLlmFetch({
    apiUrl: \`http://127.0.0.1:\${server.port}/\${path}\`,
    requestBody: {},
    signal: undefined,
    llmStartTime: performance.now(),
    model: "test/model",
    reqLog: log,
    llmLog: log,
  });
  return await response.text();
}));
console.log(JSON.stringify(bodies));
process.exit(0);
`;

test("a silent model does not end the upstream request", async () => {
  const dir = await makeTempDir({ prefix: "llm-idle-" });
  try {
    const child = join(dir, "child.ts");
    await fs.writeFile(child, CHILD);
    // Lowers Bun's default limit of five minutes; one second takes effect
    // after eight. Deno has no such limit.
    const { code, stdout, stderr } = await runScript(child, {
      env: { BUN_CONFIG_HTTP_IDLE_TIMEOUT: "1" },
    });
    assertEquals(code, 0, stderr);
    assertEquals(JSON.parse(stdout.trim().split("\n").at(-1)!), ["first last", "first last"]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
