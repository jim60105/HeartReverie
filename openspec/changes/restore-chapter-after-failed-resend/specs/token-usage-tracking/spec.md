# Token usage tracking

## MODIFIED Requirements

### Requirement: Deleting the last chapter prunes its usage record

When the highest-numbered chapter `N` is deleted via `DELETE /api/stories/:series/:name/chapters/last`, or replaced by a resend, the backend SHALL remove the usage records of chapter `N` from `_usage.json` and keep those of the chapters up to `N - 1`, so persisted totals do not drift upward. A resend that does not complete SHALL bring the old records back. When `_usage.json` is absent, nothing SHALL be removed.

#### Scenario: Last-chapter delete removes only the deleted chapter's record
- **GIVEN** a story whose `_usage.json` contains one record for chapter 1 and one record for chapter 2, and the directory contains `001.md` and `002.md`
- **WHEN** the last chapter is deleted via DELETE-last
- **THEN** `_usage.json` SHALL retain only the chapter-1 record and SHALL NOT contain the chapter-2 record

#### Scenario: Resend
- **GIVEN** the same story
- **WHEN** a resend completes
- **THEN** `_usage.json` SHALL contain the record of chapter 1 and, when the provider reported the usage, one record of the new chapter 2
- **AND** when the resend fails instead, `_usage.json` SHALL have its old content

#### Scenario: Prune is a no-op when no usage ledger exists
- **GIVEN** a story with chapters `001.md` and `002.md` but no `_usage.json`
- **WHEN** the last chapter is deleted
- **THEN** the deletion SHALL succeed and SHALL NOT create or fail on the missing `_usage.json`
