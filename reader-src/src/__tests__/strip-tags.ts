// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later

// Each near miss would disappear if a sibling's i, m or s flag leaked.
export const sharedTags = [
  "veil",
  "/soft/i",
  "/exact/g",
  "/^cut$/m",
  "/^pin$/",
  "/wide.end/s",
  "/thin.end/",
  "/(?<letter>A|B):\\k<letter>/",
];

export const chapter =
  "Start<VeIl>one\ntwo</veil>SoFtsoft|exactExactexact\ncut\nCUT\npin\n" +
  "wide\nend|thin\nend|A:AB:BA:B|keep<prompt>reader</prompt><screen>provider</screen>";

export const forPrompt = "Start|Exact\n\nCUT\npin\n|thin\nend|A:B|keep<screen>provider</screen>";
export const forDisplay = "Start|Exact\n\nCUT\npin\n|thin\nend|A:B|keep<prompt>reader</prompt>";
