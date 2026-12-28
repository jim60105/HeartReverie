# Proposal

## Why

When the container runs with a changing UID and the shared group 0, as on OpenShift, saving a lore passage or the prompt template that another UID created answers 500 although the new text is on disk: only the owner may change a file's mode, and the server insists on doing so after every write. A lore request whose path is a directory also answers 500, and a client can create such a directory with an ordinary save.

## What Changes

- After a write, the server changes the mode only if it is not `0664` yet, and logs a warning instead of failing when it cannot. One helper does this for all ten places in `writer/` that set the mode.
- Lore routes: `GET` and `DELETE` on a directory answer 404, `PUT` answers 409.
- The spec `container-file-permissions` names the file that really creates the chapter directory, and limits the promise about the mode to files that the server owns.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `container-file-permissions`: a failed mode change does not fail a write; corrected file name.
- `lore-api`: a directory is not a passage.

## Impact

One new module in `writer/lib/`, one predicate in `writer/lib/errors.ts`, four library modules, four route modules, and tests. New files still get mode `0664` and new directories `0775`. Clients that read the status of these requests see success, 404 or 409 instead of 500.

## Batch:

- depends-on: none

`raise-lint-severities` also edits `writer/lib/story-config.ts` and goes after this change. No file overlaps with the other changes of the batch.
