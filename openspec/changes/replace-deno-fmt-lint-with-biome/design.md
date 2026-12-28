# Design

## Context

`deno fmt` covers 456 files and `deno lint` 433. On the formatted tree, Biome 2.6.12 with the recommended rules reports 39 lint errors: assignments in expressions (10), iterable callback returns (10), control characters in regular expressions (9), unsafe optional chaining (5), exports in tests (2), implicit `any` (2) and a shadowed global (1). It also reports 65 warnings and 20 notes.

## Goals / Non-Goals

**Goals:** the same file scope and nearest style as the `deno.json` settings; no Deno in any workflow or script.

**Non-Goals:** formatting Markdown or `.vue` files, adopting new style rules, import sorting, and behaviour changes. A lint finding that needs one is suppressed with a reason and reported.

## Decisions

### Configuration

`biome.json`:

```json
{
  "$schema": "./node_modules/@biomejs/biome/configuration_schema.json",
  "vcs": { "enabled": true, "clientKind": "git", "useIgnoreFile": true },
  "files": {
    "includes": [
      "**/*.ts",
      "**/*.tsx",
      "**/*.js",
      "**/*.jsx",
      "**/*.json",
      "**/*.jsonc",
      "**/*.yaml",
      "**/*.yml",
      "**/*.css",
      "!!.worktrees",
      "!**/.*",
      ".github",
      "!**/node_modules",
      "!**/vendor",
      "!reader-dist",
      "!coverage",
      "!playground",
      "!themes",
      "!helm/heart-reverie/templates",
      "!openspec/changes/archive"
    ]
  },
  "formatter": { "indentStyle": "space", "indentWidth": 2, "lineWidth": 100, "expand": "auto" },
  "javascript": {
    "formatter": {
      "quoteStyle": "double",
      "semicolons": "always",
      "arrowParentheses": "always",
      "trailingCommas": "all"
    }
  },
  "json": { "formatter": { "expand": "auto" } },
  "css": { "parser": { "tailwindDirectives": true } },
  "linter": {
    "includes": ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx"],
    "rules": {
      "preset": "recommended",
      "style": { "noNonNullAssertion": "off", "useTemplate": "off" },
      "complexity": { "useLiteralKeys": "off" }
    }
  }
}
```

The style options and the rules equal those of the plugin repository. Only the file scope differs:

- `vcs.useIgnoreFile` leaves out files that Git ignores, which `deno fmt` skipped too.
- `!**/.*` leaves out hidden files and directories, as Deno did, and `.github` brings the workflows back. The old specification claimed that `deno fmt` covers `.github/workflows/`, but Deno skips hidden directories. The extension list still applies inside `.github/`.
- `!!.worktrees` keeps Biome from indexing linked worktrees. Without an exclusion it stops with an error when a worktree there holds a second `biome.json`.
- `linter.includes` limits linting to script files. The formatter also covers CSS, JSON and YAML.
- `docs/` needs no entry, because it holds only HTML, Markdown and images.

`@biomejs/biome` is pinned to exactly `2.6.12` in `devDependencies`. The disabled rules match the current policy: strict index access makes non-null assertions common, and the other two are stylistic. Warnings do not fail the command; errors do.

Some rules that failed under `deno lint` are only warnings or notes in Biome's recommended set: `noExplicitAny`, `noPrototypeBuiltins`, `noBannedTypes`, `noTsIgnore`, `useConst` and `noExtraBooleanCast`. `noUnusedVariables` and `noUnusedImports` are warnings too, but `tsc` and `vue-tsc` fail on both in TypeScript files. Raising a severity here alone would make the two repositories differ, so it is left to a later change that covers both.

### Scripts

`fmt`: `biome format --write .`; `fmt:check`: `biome format --max-diagnostics=none .`; `lint`: `biome lint --max-diagnostics=none .`. Biome prints 20 diagnostics by default, so warnings could hide the error that failed the command.

### Suppressions

Replace each `// deno-lint-ignore <rule>` whose rule Biome reports with `// biome-ignore lint/<group>/<rule>: <reason>`, and delete the others. Biome requires the reason, so the current "reason after `--`" policy is enforced by the tool. Deliberate control-character sanitising in regular expressions is suppressed, not rewritten.

### Lint fixes

A fix may not change behaviour. `forEach` callbacks get a block body, `?.` before a type assertion becomes `!` in tests, two variables get a type, and one local variable in a test gets another name. A cast to `any` that is not needed is removed. Loops that advance in their condition and the `export {}` that makes a test file a module are suppressed. Warnings and notes stay as they are.

### Commits

1. The configuration, scripts, workflows, documentation and the Purposes of the main specs.
2. The output of `bun run fmt` and nothing else. Run it until it changes nothing: the formatter needs a second run for `useChapterActions.test.ts`.
3. The full hash of the formatting commit in `.git-blame-ignore-revs`.
4. The lint fixes and suppressions.

The hash must survive, so the formatting commit is never amended or rebased, and the branch reaches `master` with a merge commit or a fast-forward, not by squashing.

### Workflows

`ci.yaml` job `fmt-lint` uses `oven-sh/setup-bun@v2`, `bun install --frozen-lockfile`, `bun run fmt:check` and `bun run lint`. The `Setup Deno` step disappears from `ci.yaml`, from the job `plugins` in `docker-publish-latest.yaml` and from `copilot-setup-steps.yaml`.

### Purposes of the main specs

This change rewrites two Purposes in `openspec/specs/` directly, because a delta cannot carry a Purpose and the archive step does not edit content: `code-style-tooling` names `biome.json` and `bun run`, and `vue-frontend-tests` no longer describes a migration from `Deno.test`.

## Risks / Trade-offs

- [A lint fix changes behaviour] → lint fixes are a separate commit, and the full suite runs after it.
- [Large diff hides an edit] → task 2.1 proves that the formatting commit is reproducible and that syntax trees and parsed values are the same before and after.
