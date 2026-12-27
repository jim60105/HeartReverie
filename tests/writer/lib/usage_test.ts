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
import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import {
  appendUsage,
  buildRecord,
  computeTotals,
  copyUsage,
  pruneUsage,
  readUsage,
  USAGE_BACKUP_FILENAME,
  USAGE_FILENAME,
} from "../../../writer/lib/usage.ts";
import { stub } from "@std/testing/mock";

function makeRecord(
  chapter: number,
  prompt: number,
  completion: number,
): ReturnType<typeof buildRecord> {
  return buildRecord({
    chapter,
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: prompt + completion,
    model: "test-model",
  });
}

Deno.test({
  name: "usage lib",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async (t) => {
    await t.step("readUsage returns [] when file is absent", async () => {
      const dir = await Deno.makeTempDir({ prefix: "usage-missing-" });
      try {
        assertEquals(await readUsage(dir), []);
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });

    await t.step("readUsage returns [] on malformed JSON (no backup written)", async () => {
      const dir = await Deno.makeTempDir({ prefix: "usage-bad-" });
      try {
        await Deno.writeTextFile(join(dir, USAGE_FILENAME), "{not-json");
        const out = await readUsage(dir);
        assertEquals(out, []);
        // readUsage must not create a backup
        try {
          await Deno.stat(join(dir, USAGE_BACKUP_FILENAME));
          throw new Error("backup should not exist");
        } catch (err) {
          if (!(err instanceof Deno.errors.NotFound)) throw err;
        }
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });

    await t.step("round-trip appendUsage then readUsage", async () => {
      const dir = await Deno.makeTempDir({ prefix: "usage-rt-" });
      try {
        const rec = makeRecord(1, 10, 5);
        await appendUsage(dir, rec);
        const out = await readUsage(dir);
        assertEquals(out.length, 1);
        assertEquals(out[0]!.chapter, 1);
        assertEquals(out[0]!.promptTokens, 10);
        assertEquals(out[0]!.completionTokens, 5);
        assertEquals(out[0]!.totalTokens, 15);
        assertEquals(out[0]!.model, "test-model");
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });

    await t.step("computeTotals sums arithmetic", () => {
      const records = [
        makeRecord(1, 10, 5),
        makeRecord(2, 20, 7),
        makeRecord(3, 3, 4),
      ];
      const totals = computeTotals(records);
      assertEquals(totals, {
        promptTokens: 33,
        completionTokens: 16,
        totalTokens: 49,
        count: 3,
      });
    });

    await t.step("5 concurrent appendUsage calls serialise without loss", async () => {
      const dir = await Deno.makeTempDir({ prefix: "usage-concurrent-" });
      try {
        const tasks = [1, 2, 3, 4, 5].map((n) => appendUsage(dir, makeRecord(n, n * 10, n)));
        await Promise.all(tasks);
        const out = await readUsage(dir);
        assertEquals(out.length, 5);
        const chapters = out.map((r) => r.chapter).sort((a, b) => a - b);
        assertEquals(chapters, [1, 2, 3, 4, 5]);
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });

    await t.step("malformed file is backed up and reset to one record", async () => {
      const dir = await Deno.makeTempDir({ prefix: "usage-bak-" });
      try {
        await Deno.writeTextFile(join(dir, USAGE_FILENAME), "not-valid-json");
        await appendUsage(dir, makeRecord(1, 1, 1));
        const backupExists = await Deno.stat(join(dir, USAGE_BACKUP_FILENAME));
        assertEquals(backupExists.isFile, true);
        const out = await readUsage(dir);
        assertEquals(out.length, 1);
        assertEquals(out[0]!.chapter, 1);
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });

    await t.step("appendUsage swallows errors when story dir does not exist", async () => {
      // Target a non-existent directory; appendUsage must not throw.
      await appendUsage("/nonexistent-path-for-usage-test-xyz", makeRecord(1, 1, 1));
    });

    await t.step("readUsage returns [] when _usage.json is not an array", async () => {
      const dir = await Deno.makeTempDir({ prefix: "usage-nonarray-" });
      try {
        await Deno.writeTextFile(join(dir, USAGE_FILENAME), JSON.stringify({ hello: "world" }));
        assertEquals(await readUsage(dir), []);
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });

    await t.step("readUsage filters malformed records and keeps valid entries", async () => {
      const dir = await Deno.makeTempDir({ prefix: "usage-filter-" });
      try {
        await Deno.writeTextFile(
          join(dir, USAGE_FILENAME),
          JSON.stringify([
            {
              chapter: 1,
              promptTokens: 10,
              completionTokens: 5,
              totalTokens: 15,
              model: "ok",
              timestamp: "2026-01-01T00:00:00.000Z",
            },
            {
              chapter: "bad",
              promptTokens: 1,
              completionTokens: 1,
              totalTokens: 2,
              model: "bad",
              timestamp: "2026-01-01T00:00:00.000Z",
            },
          ]),
        );
        const records = await readUsage(dir);
        assertEquals(records.length, 1);
        assertEquals(records[0]?.chapter, 1);
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });

    await t.step("pruneUsage removes records above keepThroughChapter", async () => {
      const dir = await Deno.makeTempDir({ prefix: "usage-prune-" });
      try {
        await appendUsage(dir, makeRecord(1, 10, 1));
        await appendUsage(dir, makeRecord(2, 20, 2));
        await appendUsage(dir, makeRecord(3, 30, 3));

        await pruneUsage(dir, 2);
        const records = await readUsage(dir);
        assertEquals(records.map((r) => r.chapter), [1, 2]);
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });

    await t.step("copyUsage copies only records at or below keepThroughChapter", async () => {
      const src = await Deno.makeTempDir({ prefix: "usage-copy-src-" });
      const dst = await Deno.makeTempDir({ prefix: "usage-copy-dst-" });
      try {
        await appendUsage(src, makeRecord(1, 10, 1));
        await appendUsage(src, makeRecord(2, 20, 2));
        await appendUsage(src, makeRecord(3, 30, 3));

        await copyUsage(src, dst, 2);
        const copied = await readUsage(dst);
        assertEquals(copied.map((r) => r.chapter), [1, 2]);
      } finally {
        await Deno.remove(src, { recursive: true });
        await Deno.remove(dst, { recursive: true });
      }
    });

    await t.step("copyUsage swallows destination write errors", async () => {
      const src = await Deno.makeTempDir({ prefix: "usage-copy-error-src-" });
      const dst = await Deno.makeTempDir({ prefix: "usage-copy-error-dst-" });
      const writeStub = stub(fs, "writeFile", () => {
        throw new Error("write denied");
      });
      try {
        await appendUsage(src, makeRecord(1, 1, 1));
        await copyUsage(src, dst, 1);
      } finally {
        writeStub.restore();
        await Deno.remove(src, { recursive: true });
        await Deno.remove(dst, { recursive: true });
      }
    });

    await t.step("buildRecord propagates upstreamCostUsd when finite and non-negative", () => {
      const rec = buildRecord({
        chapter: 1,
        promptTokens: 10,
        completionTokens: 20,
        totalTokens: 30,
        model: "m",
        upstreamCostUsd: 0.0123,
      });
      assertEquals(rec.upstreamCostUsd, 0.0123);
    });

    await t.step("buildRecord omits upstreamCostUsd when absent", () => {
      const rec = buildRecord({
        chapter: 1,
        promptTokens: 10,
        completionTokens: 20,
        totalTokens: 30,
        model: "m",
      });
      assertEquals("upstreamCostUsd" in rec, false);
      assertEquals(rec.upstreamCostUsd, undefined);
    });

    await t.step("buildRecord drops upstreamCostUsd when null/negative/non-finite", () => {
      for (const bad of [null, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const rec = buildRecord({
          chapter: 1,
          promptTokens: 10,
          completionTokens: 20,
          totalTokens: 30,
          model: "m",
          upstreamCostUsd: bad as number | null,
        });
        assertEquals("upstreamCostUsd" in rec, false, `bad input: ${String(bad)}`);
      }
    });

    await t.step("appendUsage + readUsage roundtrip upstreamCostUsd", async () => {
      const dir = await Deno.makeTempDir({ prefix: "usage-cost-roundtrip-" });
      try {
        const withCost = buildRecord({
          chapter: 1,
          promptTokens: 10,
          completionTokens: 20,
          totalTokens: 30,
          model: "m",
          upstreamCostUsd: 0.005,
        });
        const withoutCost = buildRecord({
          chapter: 2,
          promptTokens: 1,
          completionTokens: 2,
          totalTokens: 3,
          model: "m",
        });
        await appendUsage(dir, withCost);
        await appendUsage(dir, withoutCost);
        const records = await readUsage(dir);
        assertEquals(records.length, 2);
        assertEquals(records[0]!.upstreamCostUsd, 0.005);
        assertEquals("upstreamCostUsd" in records[1]!, false);
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });
  },
});
