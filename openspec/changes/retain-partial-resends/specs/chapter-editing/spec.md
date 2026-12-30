# Spec Delta

## MODIFIED Requirements

### Requirement: A resend replaces the last chapter only when it completes

A resend SHALL replace chapter N on either transport only when its transaction completes with a normal answer or an accepted incomplete answer. Prompt assembly, hooks and chapter listing SHALL exclude the old version during generation. The generation lock SHALL cover set-aside through commit or rollback, including any failed recovery attempt.

#### Scenario: Completed resend
- **GIVEN** a story with the chapters 1 and 2 and their companion files
- **WHEN** a resend completes
- **THEN** `002.md` SHALL contain only the new version, the files of chapter 1 SHALL be unchanged, and `_usage.json` SHALL contain no record of the old chapter 2

#### Scenario: What the prompt is built from
- **WHEN** a resend builds the prompt
- **THEN** the story directory SHALL contain neither `002.md`, `002-state.yaml`, `002-state-diff.yaml` nor `current-status.yaml`, and `_usage.json` SHALL contain no record of chapter 2

#### Scenario: Story without chapters
- **WHEN** a resend is requested for a story that has no chapter, over either transport
- **THEN** it SHALL behave like a normal message and write chapter 1

#### Scenario: Another generation is running
- **WHEN** a resend is requested while a generation is active for the story
- **THEN** it SHALL be refused with the code `concurrent` (HTTP 409), and no file SHALL change

#### Scenario: Another request is building its prompt
- **WHEN** a resend is requested while a chat or continue request for the story builds its prompt
- **THEN** it SHALL be refused in the same way, so the other request never sees the story while a chapter is set aside

#### Scenario: Accepted incomplete answer
- **WHEN** a provider filters a replacement or delivery ends early with a nonblank story body after stream processing
- **THEN** the server SHALL commit the received body at N with its incomplete reason, replacing the old version and usage as for a normal answer

### Requirement: A resend that does not complete restores the old chapter

A replacement transaction without an accepted result SHALL restore the previous chapter and companions before reporting failure and releasing its lock. If restoration fails, recovery protections SHALL apply. A resend without a chapter to replace SHALL follow ordinary send semantics.

#### Scenario: Failure before the first text
- **WHEN** a resend fails because the template cannot be rendered, or because the provider refuses the request
- **THEN** every file of the story SHALL have its content from before the resend

#### Scenario: Provider breaks off
- **WHEN** the provider sends an explicit error event, or no nonblank story text survives, even with a final mark or a filter signal
- **THEN** every file of the story SHALL have its content from before the resend, and the partial text SHALL be gone

#### Scenario: Content filter cuts the answer off
- **WHEN** the provider delivers story text and ends the answer to a resend with the `finish_reason` `content_filter`, or with a `response.incomplete` whose `incomplete_details.reason` is `content_filter`
- **THEN** the replacement SHALL be committed with `incompleteReason: "content_filter"`
- **AND** a following `[DONE]`, a stop or a lost connection SHALL NOT change this

#### Scenario: Answer ends at the token limit
- **WHEN** the provider ends the answer to a resend with body text because of the token limit (`length` or `max_output_tokens`)
- **THEN** the resend SHALL count as completed without an incomplete reason

#### Scenario: User stops the resend
- **WHEN** the user aborts a resend before a provider terminal event, or the connection that requested it closes meanwhile
- **THEN** every file of the story SHALL have its content from before the resend, and a following resend SHALL be accepted

#### Scenario: Stop comes after the last text
- **WHEN** the user aborts a resend, or its connection closes, after the final mark of an answer that the content filter did not cut off has arrived, for example while a `post-response` handler runs
- **THEN** the resend SHALL complete, and the new version SHALL stay

#### Scenario: Interrupted upstream
- **WHEN** the provider stream ends without a final mark or reading it fails without client cancellation after usable text
- **THEN** the replacement SHALL commit with `incompleteReason: "interrupted"`

#### Scenario: Unknown incomplete reason
- **WHEN** a Responses incomplete event with missing or unrecognized reason follows usable text, even if a generic terminator follows
- **THEN** the replacement SHALL commit with `incompleteReason: "provider_incomplete"`

#### Scenario: No usable output
- **WHEN** only reasoning, a user wrapper, blank deltas or text removed by the stream hook remains
- **THEN** the server SHALL reject replacement and restore the originals, including any previous incomplete status

#### Scenario: Failure outside upstream reading
- **WHEN** a replacement write, synchronization, marker publication or pre-commit operation fails after receiving text
- **THEN** the server SHALL withhold success and roll back or retain protected recovery state

## ADDED Requirements

### Requirement: Durable incomplete chapter indication

The reader SHALL identify a committed incomplete chapter and its reason after either transport succeeds and after reopening it. The indication SHALL stay separate from story text and usage.

#### Scenario: Reopen after restart
- **WHEN** an author reopens a retained answer without token usage
- **THEN** single and batch chapter reads and the reader SHALL still identify the incomplete reason without adding text to prompts or exports

#### Scenario: Later replacement
- **WHEN** a full resend succeeds or another partial resend replaces the chapter
- **THEN** the reader SHALL show only the new result’s status, even when the content is identical

#### Scenario: Navigation and removal
- **WHEN** a user changes chapter, deletes it, rewinds past it or creates a new chapter at that number
- **THEN** the indication SHALL NOT follow the chapter number to unrelated text

#### Scenario: Interrupted marker cleanup
- **WHEN** a full edit or plugin rewrite publishes a new revision but cleanup of the former incomplete indication fails
- **THEN** the new revision SHALL read as complete after restart, including when the text is unchanged
