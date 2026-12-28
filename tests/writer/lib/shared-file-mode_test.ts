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
import { assertEquals, assertStringIncludes } from "@std/assert";
import { assertSpyCalls, stub } from "@std/testing/mock";
import { makeTempDir, test } from "../../_support/harness.ts";
import { ensureSharedFileMode } from "../../../writer/lib/shared-file-mode.ts";

test("ensureSharedFileMode", async (t) => {
  const dir = await makeTempDir();
  const path = join(dir, "file.md");
  const mode = async () => (await fs.stat(path)).mode & 0o777;
  const denied = () =>
    stub(fs, "chmod", () =>
      Promise.reject(Object.assign(new Error("not the owner"), { code: "EPERM" })),
    );
  try {
    await fs.writeFile(path, "text");

    await t.step("sets 0664 on a file with another mode", async () => {
      await fs.chmod(path, 0o600);
      await ensureSharedFileMode(path);
      assertEquals(await mode(), 0o664);
    });

    await t.step("leaves a file that already has 0664 alone", async () => {
      const chmod = denied();
      const warn = stub(console, "warn", () => {});
      try {
        await ensureSharedFileMode(path);
        assertSpyCalls(chmod, 0);
        assertSpyCalls(warn, 0);
      } finally {
        warn.restore();
        chmod.restore();
      }
    });

    await t.step("warns and does not throw when the mode cannot be changed", async () => {
      await fs.chmod(path, 0o666);
      const chmod = denied();
      const warn = stub(console, "warn", () => {});
      try {
        await ensureSharedFileMode(path);
        assertSpyCalls(chmod, 1);
        assertSpyCalls(warn, 1);
        assertStringIncludes(String(warn.calls[0]?.args[0]), path);
      } finally {
        warn.restore();
        chmod.restore();
      }
      assertEquals(await mode(), 0o666);
    });

    await t.step("does not throw when the file is gone", async () => {
      await ensureSharedFileMode(join(dir, "missing.md"));
    });
  } finally {
    await fs.rm(dir, { recursive: true });
  }
});
