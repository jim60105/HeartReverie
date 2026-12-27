# Spec Delta

## ADDED Requirements

### Requirement: Frontend tests run on Vitest

All frontend tests SHALL use Vitest as the runner and assertion library, replacing `Deno.test` and `@std/assert`, with `@vue/test-utils` for mounting components. `bun run test:frontend` SHALL run the Vitest version pinned in `bun.lock`, and `bun run test` SHALL include it. Configuration SHALL live in `reader-src/vite.config.ts` or a dedicated `reader-src/vitest.config.ts` with `jsdom` or `happy-dom`.

#### Scenario: Tests run via package script
- **WHEN** `bun run test:frontend` is executed
- **THEN** Vitest SHALL run all frontend test files, reporting results with pass/fail counts

#### Scenario: Vitest environment configured
- **WHEN** the Vitest configuration is loaded
- **THEN** it SHALL specify a DOM environment (`jsdom` or `happy-dom`) for browser API simulation

#### Scenario: No Deno.test references remain
- **WHEN** the frontend test directory is searched for `Deno.test` or `@std/assert` imports
- **THEN** zero matches SHALL be found — all tests SHALL use Vitest `describe`/`it`/`expect` patterns

#### Scenario: No npx invocations in test command
- **WHEN** the `test:frontend` script in `package.json` is examined
- **THEN** it SHALL NOT contain `npx`

## MODIFIED Requirements

### Requirement: Test coverage matching or exceeding current baseline

The migrated test suite SHALL contain at least 113 test cases (matching the current 13 top-level tests with 113 subtests across 7 files). New component and composable tests SHALL expand coverage beyond the current baseline. The test suite SHALL cover all 7 original test domains: markdown rendering, options panel parsing, plugin hooks, status bar parsing, HTML utilities, variable display parsing, and Vento error display.

#### Scenario: Minimum test count met
- **WHEN** `bun run test:frontend` completes
- **THEN** the total number of test cases (Vitest `it()` blocks) SHALL be at least 113

#### Scenario: All 7 original domains covered
- **WHEN** the test file listing is examined
- **THEN** test files SHALL exist covering: markdown rendering pipeline, options panel parsing, plugin hook dispatcher, status bar parsing, HTML utility functions, variable display parsing, and Vento error display

#### Scenario: New component tests expand coverage
- **WHEN** the total test count is compared to the baseline
- **THEN** component mount/render tests and composable state tests SHALL represent additional test cases beyond the 113 parser/utility baseline

## REMOVED Requirements

### Requirement: Test framework migration to Vitest

**Reason**: Replaced by `Frontend tests run on Vitest`, because some of its scenarios describe the previous toolchain and no longer apply.

**Migration**: See `Frontend tests run on Vitest` in this specification.
