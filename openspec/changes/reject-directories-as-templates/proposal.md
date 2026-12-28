# Proposal

## Why

`fix-foreign-file-and-directory-errors` makes the lore routes answer precisely when a path names a directory. The template routes accept the same paths as `lore:` templates and still answer 500. A failed save also renames an existing backup file next to the directory.

## What Changes

- `GET /api/templates/source` answers 404 if the path names a directory.
- `PUT /api/templates` answers 409 in this case and changes nothing on disk.

The list, the variables, the lint and the preview need no change. They do not read the file that a path names.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `template-editor`: answers for a path that names a directory.

## Impact

- `writer/lib/path-safety.ts`, `writer/routes/templates-read.ts`, `writer/routes/templates-write.ts` and `tests/writer/routes/templates_test.ts`.
- `repair-docs-and-skill-links` adds the change to the changelog entry about directories.

## Batch:

- depends-on: fix-foreign-file-and-directory-errors

It uses `isDirectoryError()` from that change, which also edits `writer/lib/path-safety.ts`. `correct-moved-names-in-specs` changes other requirements of `template-editor`.
