# Proposal

## Why

A resend sets `current-status.yaml` aside and then runs `prompt-assembly`, where the `state` plugin is specified to write that file again. The resend rejects the rebuilt file, its rollback fails on the same check, and every later write to the story returns `Story recovery required`, even after a restart. This happens on every resend of a story with an `init-status.yaml` while the plugin is enabled.

## What Changes

- Accept a rebuilt `current-status.yaml` in the story directory while a resend is pending.
- On rollback, replace the rebuilt file with the version from before the resend, or remove it if there was none. On completion, keep the rebuilt file.
- Continue to refuse a link, a directory or a file with several hard links at that path, and any unexpected file at every other companion path.
- Clarify that the prompt is built without the old status file, which plugins may rebuild.
- Stories that are already blocked for this reason recover at the next start or write, without manual repair.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chapter-editing`: Permit the aggregate status file to be rebuilt during a resend, and define its rollback and completion.

## Impact

`writer/lib/chapter-set-aside.ts` and the resend tests. The journal format, the API and plugins do not change.
