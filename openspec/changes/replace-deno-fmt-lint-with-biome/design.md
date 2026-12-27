# Design

## Context

A trial with Biome 2.6.12 formatted all configured types, including YAML. With the recommended rules it reported 35 lint errors in the core: control characters in regular expressions (9), iterable callback returns (9), assignments in expressions (10), unsafe optional chaining (5) and implicit `any` (2). Of about 1,085 warnings, 1,014 were `noNonNullAssertion`.

## Goals / Non-Goals

**Goals:** the same file scope and nearest style as the `deno.json` settings; no Deno in any workflow.

**Non-Goals:** formatting Markdown or `.vue` files, adopting new style rules, import sorting, and behaviour changes. A lint finding that needs one is suppressed with a reason and reported.

## Decisions

### Configuration

`biome.json`:

```json
{
  "$schema": "./node_modules/@biomejs/biome/configuration_schema.json",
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
  "files": { "includes": ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx", "**/*.json", "**/*.jsonc", "**/*.yaml", "**/*.yml", "**/*.css", "!**/node_modules", "!**/vendor", "!reader-dist", "!coverage", "!playground", "!themes", "!helm/heart-reverie/templates", "!openspec/changes/archive"] },
  "linter": {
    "rules": {
      "preset": "recommended",
      "style": { "noNonNullAssertion": "off", "useTemplate": "off" },
      "complexity": { "useLiteralKeys": "off" }
    }
  }
}
```

`@biomejs/biome` is pinned to exactly `2.6.12` in `devDependencies`. The disabled rules match the current policy: strict index access makes non-null assertions common, and the other two are stylistic. Warnings do not fail the command; errors do.

### Scripts

`fmt`: `biome format --write .`; `fmt:check`: `biome format .`; `lint`: `biome lint .`.

### Suppressions

Replace each `// deno-lint-ignore <rule>` whose rule Biome reports with `// biome-ignore lint/<group>/<rule>: <reason>`, and delete the others. Biome requires the reason, so the current "reason after `--`" policy is enforced by the tool. Deliberate control-character sanitising in regular expressions is suppressed, not rewritten.

### Commits

Three commits: configuration, scripts and workflows; the output of `bun run fmt` and nothing else; lint fixes and suppressions. Add the hash of the formatting commit to `.git-blame-ignore-revs`.

### Workflows

`ci.yaml` job `fmt-lint` uses `oven-sh/setup-bun@v2`, `bun install --frozen-lockfile`, `bun run fmt:check` and `bun run lint`. `docker-publish-latest.yaml` job `plugins` loses its `Setup Deno` step.

### Archive-time wording review

The archive maintainer rewrites the Purpose of `code-style-tooling` by hand so that it names `biome.json` and `bun run`.

## Risks / Trade-offs

- [A lint fix changes behaviour] → lint fixes are a separate commit, and the full suite runs after it.
- [Large diff hides an edit] → task 2.1 proves the formatting commit is reproducible.
