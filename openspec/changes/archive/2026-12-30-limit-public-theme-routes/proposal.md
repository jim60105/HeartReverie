# Proposal

## Why

`writer/app.ts` exempts every path below `/api/themes/` from the passphrase check. Only two routes are meant to be public: the list of the themes and one theme. The path also matches a route with a parameter in its first segment.

## What Changes

- Below `/api/`, only `GET /api/themes` and `GET /api/themes/:id` answer HTTP requests without a passphrase. **BREAKING** for a client that relied on other requests below this path.
- The passphrase check no longer has a list of public theme paths. The public routes are registered before it, so the router decides what matches.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `writer-backend`: passphrase verification middleware; theme routes.

## Impact

`writer/app.ts`, `tests/writer/routes/themes_test.ts`, one line of `AGENTS.md`. The reader sends no other request below this path without a passphrase.

## Batch:

- depends-on: none

`restore-chapter-after-failed-resend` adds a line to the rate limiters in `writer/app.ts`, directly above the block that this change edits, and `correct-error-and-passphrase-docs` changes another requirement of `writer-backend`. The changelog entries are part of `correct-error-and-passphrase-docs`.
