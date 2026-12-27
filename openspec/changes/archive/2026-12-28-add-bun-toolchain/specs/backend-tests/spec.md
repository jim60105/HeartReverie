# Spec Delta

## MODIFIED Requirements

### Requirement: Type checking in tests

Test files SHALL pass `bun run typecheck` without type errors. Mock objects SHALL conform to the interfaces they mock (e.g., `AppDeps`, `PluginManifest`, `HookDispatcher`). Tests SHALL NOT use `as any` to bypass type checking on mock objects.

#### Scenario: Test files pass type checking
- **WHEN** a developer runs `bun run typecheck` on all test files under `tests/writer/`
- **THEN** all `_test.ts` files SHALL pass type checking without errors

#### Scenario: Type-safe mock objects
- **WHEN** a test creates a mock object for a dependency (e.g., a mock `AppDeps` for route handler tests)
- **THEN** the mock SHALL satisfy the corresponding TypeScript interface, and any missing or incorrectly typed property SHALL produce a compile-time error
