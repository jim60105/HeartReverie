# Design

## Context

`llm-stream-frames.ts` treats almost every terminal reason as complete. `chat-stream.ts` distinguishes reasoning from `aiContent`, sets `sawModelContent` before hooks, and catches both upstream reads and unrelated failures at different levels. `chat-stream-and-persist.ts` currently throws for a filtered or unterminated replacement. The HTTP route returns `ChatResult`; WS sends only usage at completion.

## Goals / Non-Goals

Change only a real resend replacement. Respect the accepted-content decision without any text classification, editorial filtering, provider retries or new provider calls. Leave ordinary send, missing-story first send, continue and plugin-action retention policy intact. Keep metadata outside Markdown.

## Decisions

### Classify transport evidence

Add `IncompleteReason = "content_filter" | "interrupted" | "provider_incomplete"` in `writer/types/story.ts` and mirror it in reader types. Extend `readAnswerEnd`, `StreamConsumeResult`, `StreamLlmResult` and `ChatResult` without conflating stream termination and commit. Use this decision table for replacements:

| Evidence | Result with nonblank body |
| --- | --- |
| `[DONE]`, `stop`, `response.completed`, chat `length`, Responses `max_output_tokens` | Normal success. |
| `content_filter` from either transport | `content_filter`. |
| EOF without a mark, or an upstream `reader.read()` exception before a mark without client abort | `interrupted`. |
| `response.incomplete` with other or missing reason, or unfamiliar nonempty chat finish reason | `provider_incomplete`. |
| Explicit error object, `finish_reason: error`, `response.failed`, `error`, HTTP refusal, local processing or persistence failure | Fail and restore. |

Keep filter stronger than unknown incomplete, and both stronger than generic terminators. Ignore empty finish reasons and parse a final unterminated SSE line at EOF. Do not turn malformed frames into body text. Client abort or disconnect observed before a terminal event wins over EOF and read failures, including a clean read returning done. Check the signal around reads and buffered frame handling. After a provider terminal event preserve existing late-stop semantics. A local failure still wins before commit. Limit interception to the `reader.read()` call; never classify a thrown hook, decoder, delta callback, sync or close failure by error text.

Require non-whitespace model content on the content channel and `aiContent.trim()` after stream hooks; do not trim persisted text. Ignore `preContent`, protocol reasoning and generated reasoning wrappers. Exclude reasoning-only inline `<think>` or `<thinking>` envelopes (including an unclosed trailing block) and user-message wrappers from the eligibility probe on the assembled body, even across chunk boundaries. Use a bounded linear scan of recognized envelopes only. Do not infer quality or completeness from prose. No usable body means existing no-content failure and rollback even on normal completion.

### Atomic status and delivery

Extend the recovery inventory with padded `NNN-incomplete.json`, a regular versioned companion `{ version: 1, chapter: N, revision: { dev: string, ino: string }, reason: IncompleteReason }`. Capture device and inode as decimal strings from the open chapter handle using bigint stat. Reject conflicting or malformed ownership before replacing. Reserve a new private marker inode in the pending plan, write and sync it only on partial acceptance, and publish it before the same commit that finalizes the chapter. Validate the committed marker’s identity, digest and revision alongside the chapter before cleanup. Restore the old marker on rollback and omit it after a normal replacement. Treat status publication and output sync/close as required. Preserve normal post-commit dispatch and optional usage, including missing totals. Include the reason in completion logging without adding response text. A cleanup retry must never emit a second terminal outcome.

On all reads compare the marker revision to the chapter handle used for the returned content. Ignore a stale revision without deleting anything on a read. For full edits and plugin replacements require fresh-inode atomic publication while the old file still exists. A crash before marker unlink then cannot tag the new revision, even with identical bytes. Under lock retry cleanup of proven obsolete markers before another mutation could reuse an inode. After deletion, do not create a new chapter at that number until a verified orphan marker is removed. Fail closed on ambiguous ownership. Append and continue preserve the inode. Branch copies and insertion rewrites must rebind a retained marker to the new file, never copy a source revision blindly.

Maintain the companion with chapter lifetime in `story-chapter-io.ts`, `routes/chapters.ts`, `branch.ts` and replacement mode of `chat-chapter-finalize.ts`: copy on branch, remove on delete/rewind and deliberate full rewrite or edit, retain on in-place append/continue/insert. Avoid reusing stale status on new chapter creation. Refuse foreign links and malformed markers, and do not silently ignore cleanup failures. Read the reason alongside `readStateDiff` for single, batch and WS subscription content; compare the reason independently of content and diff. Never add marker bytes to context, narrative, export or token records.

Add optional `incompleteReason` to successful HTTP results and WS `chat:done` in `routes/ws-chat.ts` and `writer/types/ws.ts`, and to chapter payloads. In `reader-src/src/types/index.ts`, `useChatApi.ts` and `useChapterNav.ts`, propagate the correlated result through the regular successful reload and preserve or clear the field on batch, polling and `chapters:content` updates, including identical text. Show a localized persistent reason for the selected chapter in `ContentArea.vue` outside Markdown. Give immediate localized feedback on partial success via the existing notification flow; keep the success boolean and avoid an automatic resend.

## Risks / Trade-offs

A terminal event can arrive with the last delta or before usage. Continue draining for usage without downgrading the terminal reason. Use synthetic split chunks, same-byte replacement, old marker rollback and stale subscription tests to distinguish these races from provider failure.
