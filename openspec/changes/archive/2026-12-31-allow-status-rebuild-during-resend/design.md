# Design

## Context

See proposal.md for motivation. `Replacement.inventory()` in `writer/lib/chapter-set-aside.ts` validates every companion path before any change. It accepts an occupant at an original path only if the journal pinned its identity in advance (new chapter, marker, usage). The core cannot pin a file that a plugin will create later, so a rebuilt status always conflicts. `open()`, `commit()` and `restore()` all run this check.

The core already owns the name `current-status.yaml`: resend, delete-last and `invalidateChapterState` treat it as a derived file. The `state` plugin publishes it by renaming a temporary file, so its inode can change several times during one resend.

## Goals / Non-Goals

**Goals:** Let a resend finish or roll back whatever a plugin writes to the status file, and recover existing pending journals.

**Non-Goals:** No plugin declaration of rebuildable files, no change to the `state` plugin, and no relaxation for `NNN-state.yaml`, `NNN-state-diff.yaml`, usage, chapters or markers.

## Decisions

### Tolerate one name in the pending phase

In `inventory()`, accept an unpinned occupant only when the phase is `pending`, the name is `current-status.yaml`, and the entry is a regular file with exactly one link. Return its identity with the inventory. The recorded original must still be found in the work directory or at its original path. In the `restored` phase the strict check remains, because rollback has already settled the file.

Alternative: leave the status file out of the journal. Rejected because the prompt could then read the state of the chapter being replaced when no plugin rebuilds it, and rollback could not restore its bytes.

Alternative: change only the plugin. Rejected because `status_data` reads this file, so a resend would fall back to the initial state. Any other plugin could still block the story.

### Remove the rebuilt file during rollback

After the whole inventory has passed, `restore()` unlinks the rebuilt file through the existing `unlink()`, which checks its identity again, and then moves the backup home. This also covers a story that had no status file before. A crash between the two steps leaves the backup in the work directory and no occupant, which recovery already handles. If the file is replaced between inventory and unlink, the identity check fails and the next attempt starts over.

### Keep the rebuilt file on commit

`commit()` needs no extra step. The committed phase already allows live companions to differ from the backups, and `post-response` handlers may write the file again afterwards.

## Risks / Trade-offs

- A status file edited by hand while a resend is pending is discarded on rollback. The core cannot distinguish it from a rebuilt one. The file is derived, and the version from before the resend is restored.
- The existing `foreign status` case in `tests/writer/lib/resend_journal_test.ts` expects a conflict and must change. Unsafe entry types at the same path take its place.

## Migration Plan

Deploy the new version. Writable startup recovers pending journals blocked by a rebuilt status file. The journal format is unchanged, so a rollback of the release needs no data step.
