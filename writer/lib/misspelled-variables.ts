// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

/**
 * Vento renders an undefined variable as empty text without an error. A name
 * that is unknown may be correct, for example when its plugin is not
 * installed, so only names that nearly match an existing one are reported.
 */

import { levenshtein } from "./errors.ts";
import type { MisspelledVariable } from "../types.ts";

/** A tag that reads a variable: `name`, `name |> filter`, `if name`, `for x of name`, `message name`. */
const VARIABLE_TAG =
  /\{\{-?\s*(?:(if)\s+|for\s+(\w+)\s+of\s+|message\s+)?([A-Za-z_]\w*)\s*(?:\|>[^{}]*)?-?\}\}/g;

/** What Vento skips as a comment: from `{{#` to the first `#}}`, or to the end of the template. */
const COMMENT = /\{\{#[\s\S]*?(?:#\}\}|$)/g;

export const LORE_PREFIX = "lore_";

/** Replaces the comments with spaces, so every other character keeps its position. */
export function blankComments(template: string): string {
  return template.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, " "));
}

function withoutDigits(name: string): string {
  return name.replace(/\d+/g, "");
}

/** Number of edits between two names, or `null` when they are too different. */
function misspellingDistance(name: string, existing: string): number | null {
  const lore = name.startsWith(LORE_PREFIX) && existing.startsWith(LORE_PREFIX);
  const [a, b] = [name, existing].map((full) =>
    (lore ? full.slice(LORE_PREFIX.length) : full).toLowerCase().replaceAll("_", ""),
  ) as [string, string];
  // `scene_1` and `scene_2` are two names, not a name and its misspelling.
  if (a !== b && withoutDigits(a) === withoutDigits(b)) return null;
  const length = Math.min(a.length, b.length);
  // A tag that this story lacks can be a word close to one that it has.
  const limit = lore ? Number(length >= 6) : length >= 8 ? 2 : Number(length >= 4);
  if (Math.abs(a.length - b.length) > limit) return null;
  const distance = levenshtein(a, b);
  return distance <= limit ? distance : null;
}

/** Returns the name in `existing` that `name` nearly matches, or `null`. */
export function nearestName(name: string, existing: Iterable<string>): string | null {
  let nearest: string | null = null;
  let best = Infinity;
  for (const candidate of existing) {
    const distance = misspellingDistance(name, candidate);
    if (distance !== null && distance < best) {
      nearest = candidate;
      best = distance;
    }
  }
  return nearest;
}

/**
 * Lists the variables that `template` reads, that are not in `existing`, and
 * that nearly match a name in it. A variable that the template tests with
 * `if` is expected to be absent at times and is never listed.
 */
export function findMisspelledVariables(
  template: string,
  existing: readonly string[],
): MisspelledVariable[] {
  const read = new Set<string>();
  const skipped = new Set([...existing, "else"]);
  for (const [, tested, binder, name] of blankComments(template).matchAll(VARIABLE_TAG)) {
    if (binder) skipped.add(binder);
    (tested ? skipped : read).add(name!);
  }
  const found: MisspelledVariable[] = [];
  for (const name of read) {
    if (skipped.has(name)) continue;
    const suggestion = nearestName(name, existing);
    if (suggestion !== null) found.push({ name, suggestion });
  }
  return found;
}
