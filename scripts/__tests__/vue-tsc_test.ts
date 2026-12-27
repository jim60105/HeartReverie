// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

import fs from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertEquals, assertMatch, assertNotEquals } from "@std/assert";
import { makeTempDir, runScript, test } from "../../tests/_support/harness.ts";

const SCRIPT = fileURLToPath(new URL("../vue-tsc.ts", import.meta.url));
const PACKAGES = fileURLToPath(new URL("../../node_modules", import.meta.url));

/** Writes a project of one component and one module that uses it. */
async function writeProject(dir: string, values: { count: string; prop: string; title: string }) {
  await fs.writeFile(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "bundler",
        strict: true,
        skipLibCheck: true,
        types: [],
      },
      include: ["*.ts", "*.vue"],
    }),
  );
  // The reader declares this, too. Without support for `.vue` files the
  // compiler accepts every component through it.
  await fs.writeFile(
    join(dir, "env.d.ts"),
    `declare module "*.vue" { const component: any; export default component; }\n`,
  );
  await fs.writeFile(
    join(dir, "Card.vue"),
    `<script setup lang="ts">
const count: number = ${values.count};
const props = defineProps<{ title: string }>();
</script>
<template><p :id="props.${values.prop}">{{ count }}</p></template>
`,
  );
  await fs.writeFile(
    join(dir, "use.ts"),
    `import Card from "./Card.vue";
export const title: InstanceType<typeof Card>["$props"]["title"] = ${values.title};
`,
  );
}

test("vue-tsc checks script, template and usage of a component on Bun", async () => {
  const dir = await makeTempDir({ prefix: "vue-tsc-" });
  try {
    await fs.symlink(PACKAGES, join(dir, "node_modules"));

    await writeProject(dir, { count: `"text"`, prop: "missing", title: "5" });
    const broken = await runScript(SCRIPT, { args: ["--noEmit"], cwd: dir });
    assertNotEquals(broken.code, 0);
    assertMatch(broken.stdout, /Card\.vue\(2,\d+\): error TS2322/);
    assertMatch(broken.stdout, /Card\.vue\(5,\d+\): error TS2339/);
    assertMatch(broken.stdout, /use\.ts\(2,\d+\): error TS2322/);

    await writeProject(dir, { count: "1", prop: "title", title: `"text"` });
    const fixed = await runScript(SCRIPT, { args: ["--noEmit"], cwd: dir });
    assertEquals([fixed.code, fixed.stdout], [0, ""], fixed.stderr);
  } finally {
    await fs.rm(dir, { recursive: true });
  }
});

test("vue-tsc fails when the compiler was not patched", async () => {
  const dir = await makeTempDir({ prefix: "vue-tsc-" });
  try {
    // Stands in for a release whose compiler no longer passes through the hook.
    const fake = join(dir, "node_modules", "vue-tsc");
    await fs.mkdir(fake, { recursive: true });
    await fs.writeFile(join(fake, "index.js"), "exports.run = () => process.exit(0);\n");
    const script = join(dir, "vue-tsc.ts");
    await fs.copyFile(SCRIPT, script);

    const { code, stderr } = await runScript(script, { cwd: dir });
    assertEquals(code, 1);
    assertMatch(stderr, /nothing was checked/);
  } finally {
    await fs.rm(dir, { recursive: true });
  }
});
