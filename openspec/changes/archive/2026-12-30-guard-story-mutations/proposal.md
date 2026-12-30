# Proposal

## Why

Only chat and continue currently retry recovery. A later edit can disappear on restart, and rendering after set-aside can compute a different chapter from the write target.

## What Changes

- Gate every core story mutation and branch copy on recovery while holding the story lock.
- Return a conflict before mutation when recovery remains unresolved.
- Pass the original target into prompt construction. Treat an absent story or a story with no chapters as a first send.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chapter-editing`: Protect story mutations and preserve chapter identity across both chat transports.

## Impact

Story routes, generation registry, prompt builder, chat and plugin action orchestration. No new client input.

## Batch: Core integrity

depends-on: protect-resend-recovery

Code conflicts: Shares chat and recovery code with protect-resend-recovery and retain-partial-resends, and chat/template routes with explain-template-compatibility.
