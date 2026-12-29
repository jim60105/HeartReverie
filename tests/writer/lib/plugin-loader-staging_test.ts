// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import { assertEquals } from "@std/assert";
import { HookDispatcher } from "../../../writer/lib/hooks.ts";
import { createStagingHooks } from "../../../writer/lib/plugin-loader-staging.ts";
import { test } from "../../_support/harness.ts";

test("a plugin sets the priority in register(), and parallel dispatch in its manifest", () => {
  const { hooks, staged } = createStagingHooks({
    pluginName: "p",
    manifestHookMap: new Map([
      ["post-response", { priority: 1, parallel: true, readOnly: true, dependsOn: ["b"] }],
    ]),
    hookDispatcher: new HookDispatcher(),
    eventSubscriberUnsubs: new Set(),
  });
  const handler = async () => {};

  hooks.register("post-response", handler, {
    priority: 50,
    parallel: false,
    readOnly: false,
    dependsOn: ["c"],
  });
  hooks.register("prompt-assembly", handler, { parallel: true, readOnly: true });

  const [declared, undeclared] = staged;
  assertEquals(
    [declared!.priority, declared!.parallel, declared!.readOnly, declared!.dependsOn],
    [50, true, true, ["b", "c"]],
  );
  assertEquals(
    [undeclared!.priority, undeclared!.parallel, undeclared!.readOnly, undeclared!.dependsOn],
    [100, false, false, undefined],
  );
});
