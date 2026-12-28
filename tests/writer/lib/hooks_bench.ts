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

import { HookDispatcher } from "../../../writer/lib/hooks.ts";

function createSerialDispatcher(count: number, delayMs: number): HookDispatcher {
  const hd = new HookDispatcher();
  for (let i = 0; i < count; i++) {
    hd.register(
      "prompt-assembly",
      async () => {
        await new Promise((r) => setTimeout(r, delayMs));
      },
      100 + i,
      `serial-${i}`,
    );
  }
  return hd;
}

function createParallelDispatcher(count: number, delayMs: number): HookDispatcher {
  const hd = new HookDispatcher();
  for (let i = 0; i < count; i++) {
    hd.register(
      "post-response",
      async () => {
        await new Promise((r) => setTimeout(r, delayMs));
      },
      { parallel: true, readOnly: true, priority: 100 + i },
      `parallel-${i}`,
    );
  }
  return hd;
}

const RUNS = 10;

/** Mean duration of `RUNS` calls in milliseconds, with the dispatcher's logging muted. */
async function meanMs(run: () => Promise<unknown>): Promise<number> {
  const { log, warn, error } = console;
  console.log = console.warn = console.error = () => {};
  try {
    const start = performance.now();
    for (let i = 0; i < RUNS; i++) await run();
    return (performance.now() - start) / RUNS;
  } finally {
    Object.assign(console, { log, warn, error });
  }
}

if (import.meta.main) {
  const serial = await meanMs(() => createSerialDispatcher(20, 50).dispatch("prompt-assembly", {}));
  console.log(`dispatch — 20 serial handlers @ 50ms: ${serial.toFixed(1)} ms`);
  const parallel = await meanMs(() =>
    createParallelDispatcher(20, 50).dispatch("post-response", {}),
  );
  console.log(`dispatch — 20 parallel handlers @ 50ms: ${parallel.toFixed(1)} ms`);
}
