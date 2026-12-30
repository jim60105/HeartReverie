# Design

## Context

`chat-shared.ts` and `plugin-actions.ts` each own acquisition. Chapter edit, rewind and delete-last take the same registry lock independently. Initialization, story config and story lore lack that guard. Branch locks only its source. `story-prompt-builder.ts` computes N from the shortened history even though `executeChat` already uses the returned set-aside number for writing.

## Goals / Non-Goals

Guard core story writes, including both plugin action transports. Exclude global and series lore, system prompt configuration, plugin settings, reads and arbitrary plugin-defined file I/O. Keep the existing chapter limit, ordinary target calculation and continue parsing. Do not introduce a top-level `chapter_number` variable: that name belongs to named fragments.

## Decisions

### One acquisition boundary

Add `withRecoveredStory` in `writer/lib/story-mutation.ts`. Use `tryMarkGenerationActive` and `clearGenerationActive` from `generation-registry.ts` with `try/finally`. Reject empty or dot segments, reserved names, aliases and linked ancestors before any story read. Pass the configured data root or the root returned by the injected `safePath()` into `recoverSetAside(dataRoot, series, story)`. Never acquire again inside a mutation. Preserve cheap active checks, authentication, body validation and the earlier reader-only guard. Treat busy and `RecoveryConflict` separately: keep `concurrent` for contention, map the latter to `ChatError("conflict", "Story recovery required", 409)` in chat and equivalent 409 Problem Details for HTTP routes and plugin actions. Send existing correlated WS error envelopes. Expose no paths. Release only acquired keys even if recovery fails.

Replace `runUnderGenerationLock` and standalone recovery calls in `chat-shared.ts` with this boundary for send, continue and resend. Keep transaction-specific rollback inside. Move story config resolution inside. In `writer/routes/plugin-actions.ts` guard `runUnderLock` including append, replace, insert and discard; move story-dependent preflight reads in `plugin-actions-preflight.ts` under the guard after parameter/path checks. Preserve validation, error translation and both HTTP/WS adapters. Refuse before provider calls or mutation hooks.

In `chapters.ts` wrap PUT, both DELETE routes and POST init, including existence checks and parent creation. Retain exclusive `wx` for init. In `branch.ts` nonblockingly acquire source and destination keys before checking either, reject identical keys, recover source before listing, require a clean absent destination, then hold both through copy and failure cleanup. Never remove a directory the operation did not create. In `story-config.ts`, `lore.ts` (`handleWritePassage`, `handleDeletePassage` for story scope) and `templates-write.ts` (`parsed.value.loreScope === "story"`) guard before stat, mkdir, backup or write. Acquire the story lock outside `withWriteMutex`. Do not run recovery from GET, preview or subscription.

### Actual target identity

The story key alone does not protect a linked descendant. Within the lock check every existing path component below the story, including nested lore parents before recursive creation, and actual source, destination, sidecar, temporary and backup leaves before any mutation or branch copy. Refuse symlinks (including dangling ones), nonregular leaves and unexpected hard links. Use no-follow file opens and handle identity checks before truncation in `chat-chapter-io.ts` and lore writes, and exclusive creation for new files. Reject a link even when its target lies in another valid story. Preserve atomic write helpers and apply these checks to plugin write modes and branch recursion too. Return the same conflict before mutation; do not acquire another story’s lock by resolving through an alias.

### Explicit replacement target

Append `replacementChapterNumber?: number` after `correlationId` on `BuildPromptFn` in `writer/types/story.ts`, the `writer/lib/story.ts` adapter and `story-prompt-builder.ts`. Supply it from the active transaction in `executeChat`, never from an HTTP body or extra template variables. Use `replacementChapterNumber ?? resolveTargetChapterNumber(chapterFiles, chapters)` for rendering and write selection. Forward N to `prompt-assembly` context and preserve existing `renderSystemPrompt` propagation to fragment `chapter_number`, dynamic `chapterNumber` and downstream write hooks. Keep counts, previous content and first-round state derived from remaining history.

If `listChapterFiles` finds no files (including ENOENT), return no transaction before creating private storage. Use the ordinary send path with `replacesChapter: false`, normal `mkdir` and first chapter 1. A single initial empty `001.md` must also generate the first round; an existing higher empty target retains its number. Do not treat permission failures as absence.

## Risks / Trade-offs

A 409 replaces a possible successful write during generation. Document retry after resolution and verify independent stories still progress. Locking twice would reject the caller itself; make the helper the sole owner at each entry point.
