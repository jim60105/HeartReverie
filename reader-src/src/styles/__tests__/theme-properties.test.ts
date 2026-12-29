// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

import { readdirSync, readFileSync } from "node:fs";

/**
 * Names of the custom properties that `source` sets, in CSS or in a style object. The class
 * `tag--active` in the selector `.tag--active:hover` is none.
 */
function declared(source: string): string[] {
  return [...source.matchAll(/(?<![\w-])(--[\w-]+)"?\s*:/g)].map((match) => match[1]!);
}

it("styles use only custom properties that the theme or the same file declares", () => {
  const themeNames = declared(readFileSync("src/styles/theme.css", "utf8"));
  const files = readdirSync("src", { recursive: true, encoding: "utf8" });
  const unknown = files
    .filter((file) => /\.(vue|css)$/.test(file))
    .flatMap((file) => {
      const source = readFileSync(`src/${file}`, "utf8");
      const known = new Set([...themeNames, ...declared(source)]);
      return [...source.matchAll(/var\(\s*(--[\w-]+)/g)]
        .filter((match) => !known.has(match[1]!))
        .map((match) => `${file}: ${match[1]}`);
    });
  expect(themeNames).not.toEqual([]);
  expect(unknown).toEqual([]);
});
