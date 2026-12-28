# Design

## Context

Biome 2.6.12 with `"preset": "recommended"` gives many rules severity `warn` or `info`, and `biome lint` then exits 0. Each recommended rule of `deno lint` 2.9.0 was run against a small fixture and compared with the Biome rule for the same problem. The tree now has 49 warnings and 20 notes; 11 of the warnings belong to rules in the list below.

## Goals / Non-Goals

**Goals:** what failed under `deno lint` fails again, as far as Biome has an equivalent.

**Non-Goals:**

- Fixing or raising the other 38 warnings and 20 notes. `deno lint` did not report them.
- Treating all warnings as errors with `--error-on-warnings`. It would add rules nobody enforced before.
- `reader-src/src/components/LlmSettingsPage.vue`, which contains the same `hasOwnProperty` call but is outside the scope of the linter.

## Decisions

### Rule list

`linter.rules` in `biome.json` becomes:

```json
    "rules": {
      "preset": "recommended",
      "complexity": {
        "noAdjacentSpacesInRegex": "error",
        "noBannedTypes": "error",
        "noExtraBooleanCast": "error",
        "noUselessThisAlias": "error",
        "useLiteralKeys": "off"
      },
      "correctness": {
        "noUnusedFunctionParameters": "error",
        "noUnusedImports": "error",
        "noUnusedLabels": "error",
        "noUnusedVariables": "error"
      },
      "style": {
        "noNamespace": "error",
        "noNonNullAssertion": "off",
        "useArrayLiterals": "error",
        "useAsConstAssertion": "error",
        "useConst": "error",
        "useTemplate": "off"
      },
      "suspicious": {
        "noCatchAssign": "error",
        "noExplicitAny": "error",
        "noExtraNonNullAssertion": "error",
        "noIrregularWhitespace": "error",
        "noPrototypeBuiltins": "error",
        "noTsIgnore": "error",
        "noVar": "error",
        "useAdjacentOverloadSignatures": "error"
      }
    }
```

These are 20 rules with severity `error`; the three that are `off` stay as they are. `noVar`, `noNamespace` and `useAsConstAssertion` are not in Biome's recommended set and are named because `deno lint` enforced `no-var`, `no-namespace` and `prefer-as-const`. Recommended rules that already have severity `error` in Biome are not repeated.

Problems that `deno lint` reported and this list does not cover:

| Rule of `deno lint` | Reason |
| --- | --- |
| `no-empty` | Biome's `noEmptyBlockStatements` also rejects empty functions: 326 findings, mostly test stubs. |
| `ban-ts-comment` for `@ts-nocheck` and for `@ts-expect-error` without a reason | `noTsIgnore` covers only `@ts-ignore`. |
| `ban-unused-ignore` | Biome reports an unused suppression as a warning without a rule name to raise. |
| `no-empty-enum`, `no-invalid-regexp`, `no-invalid-triple-slash-reference`, `no-window`, `no-window-prefix` | No equivalent in Biome. |

### Fixes

Replace `Object.prototype.hasOwnProperty.call(x, k)` with `Object.hasOwn(x, k)`: twice in `reader-src/src/components/schema-field-helpers.ts`, once in `reader-src/src/lib/validation-i18n.ts`, five times in `writer/lib/story-config.ts`, twice in `tests/writer/lib/chat_shared_reasoning_test.ts`. Both forms return the same for these plain objects.

In `plugins/reading-progress/frontend.js`, function `restoreScroll`, remove `let resizeCount = 0;` and `resizeCount++;`. Nothing reads the counter.

Use no suppression comments.

## Risks / Trade-offs

- [The plugin repository can drift] → both repositories use the same `linter.rules`; only `files.includes` differs. Its own change carries the list.
