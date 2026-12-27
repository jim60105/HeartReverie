# Spec Delta

## REMOVED Requirements

### Requirement: Deno test migration

**Reason**: Tests register through the project harness, so the runner is no longer part of the contract.

**Migration**: Use `test` from `tests/_support/harness.ts`; see `test-infrastructure`.
