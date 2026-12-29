# Proposal

## Why

Two texts contradict what the server does on purpose:

- The requirement "Error response sanitization" forbids to forward the error text of the LLM provider. The server forwards it, and two newer requirements demand that, because the user needs it to find out why a provider refuses a request.
- `.env.example` says that `PASSPHRASE` can be left unset for open access. The server then answers the API requests with 503. The purpose of the spec `passphrase-gate` also calls the passphrase optional.

This change also adds the changelog entries for the whole batch.

## What Changes

- The requirement about error details says that the error text of the provider is forwarded, and that the details of unexpected errors of the server are not. The behaviour does not change.
- `.env.example` and the purpose of `passphrase-gate` say that the passphrase is required.
- `CHANGELOG.md` gets the entries of all seven changes.

The wording of the changelog and of the comment is human-reviewed; see "Human review" in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `writer-backend`: error details in responses.

## Impact

`.env.example`, `CHANGELOG.md`, `openspec/specs/passphrase-gate/spec.md` (its `## Purpose` only). No code.

## Batch:

- depends-on: limit-public-theme-routes
- depends-on: limit-template-filters
- depends-on: keep-built-in-plugin-on-refusal
- depends-on: protect-plugin-settings
- depends-on: preview-unsaved-template
- depends-on: restore-chapter-after-failed-resend

The changelog describes the merged result of the other six, so this change comes last. It is the only one that edits `CHANGELOG.md`. `limit-public-theme-routes` and `restore-chapter-after-failed-resend` change other requirements of `writer-backend`.
