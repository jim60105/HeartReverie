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

import { readonly, shallowRef } from "vue";
import { apiFetch } from "@/lib/api";

interface PromptStatus {
  readerOnly: boolean;
  restrictedSyntax: true;
  source: "default" | "custom" | "unavailable";
  promptRemapped: boolean;
}

const status = shallowRef<PromptStatus | null>(null);
const failed = shallowRef(false);
let sequence = 0;

/** Invalidate in-flight responses before another session can see them. */
function clear() {
  sequence++;
  status.value = null;
  failed.value = false;
}

/** Status is advisory. It must never delay reading or turn a successful write into a failure. */
async function refresh() {
  const request = ++sequence;
  try {
    const res = await apiFetch("/api/prompt-status");
    const data: PromptStatus = await res.json();
    if (request !== sequence) return;
    if (
      typeof data?.readerOnly !== "boolean" ||
      data.restrictedSyntax !== true ||
      typeof data.promptRemapped !== "boolean" ||
      !["custom", "default", "unavailable"].includes(data.source)
    ) {
      throw new Error("Invalid prompt status");
    }
    status.value = data;
    failed.value = false;
  } catch {
    if (request !== sequence) return;
    status.value = null;
    failed.value = true;
  }
}

/** Shared by the unlocked app and both system template editors. */
export function usePromptStatus() {
  return { status: readonly(status), failed: readonly(failed), refresh, clear };
}
