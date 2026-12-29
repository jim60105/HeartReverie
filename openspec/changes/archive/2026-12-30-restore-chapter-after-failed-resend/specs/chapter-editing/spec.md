# Chapter editing

## ADDED Requirements

### Requirement: A resend replaces the last chapter only when it completes

A resend SHALL generate a new version of the last chapter `N`, over WebSocket and over HTTP alike. While it runs, the prompt, the plugin hooks and the chapter list SHALL see the story without the old chapter. Only when the generation has completed SHALL the old chapter be deleted. The generation SHALL hold the generation lock from before the old chapter is set aside until the new one is final or the old one is back.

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

### Requirement: A resend that does not complete restores the old chapter

When a resend ends in any other way than a completed generation, the server SHALL restore the old chapter and its companion files with their old content before it reports the error and releases the generation lock. Text that the resend had written SHALL be discarded. This SHALL take precedence over every requirement that keeps the partial text of a generation.

#### Scenario: Failure before the first text
- **WHEN** a resend fails because the template cannot be rendered, or because the provider refuses the request
- **THEN** every file of the story SHALL have its content from before the resend

#### Scenario: Provider breaks off
- **WHEN** the provider reports an error, ends without any text, or ends its response without a final mark (`[DONE]`, a non-empty `finish_reason`, `response.completed` or `response.incomplete`), after the new chapter file has been opened
- **THEN** every file of the story SHALL have its content from before the resend, and the partial text SHALL be gone

#### Scenario: Content filter cuts the answer off
- **WHEN** the provider ends the answer to a resend with the `finish_reason` `content_filter`, or with a `response.incomplete` whose `incomplete_details.reason` is `content_filter`
- **THEN** every file of the story SHALL have its content from before the resend, and the reported error SHALL name the content filter
- **AND** a following `[DONE]`, a stop or a lost connection SHALL NOT change this

#### Scenario: Answer ends at the token limit
- **WHEN** the provider ends the answer to a resend because of the token limit
- **THEN** the resend SHALL count as completed

#### Scenario: User stops the resend
- **WHEN** the user aborts a resend while its text arrives, or the connection that requested it closes meanwhile
- **THEN** every file of the story SHALL have its content from before the resend, and a following resend SHALL be accepted

#### Scenario: Stop comes after the last text
- **WHEN** the user aborts a resend, or its connection closes, after the final mark of an answer that the content filter did not cut off has arrived, for example while a `post-response` handler runs
- **THEN** the resend SHALL complete, and the new version SHALL stay

### Requirement: Interrupted resends are recovered

When the server process ends during a resend of a story that the story list shows, the next start SHALL restore the old chapter before the server accepts requests, unless the new version was already final. It SHALL follow no symbolic link. A story that cannot be recovered SHALL be logged as an error and SHALL NOT stop the start. A chat or continue request for a story that still waits for its recovery SHALL recover it first. The start of a server in reader-only mode SHALL NOT recover anything.

#### Scenario: Process ends at any point before the new version is final
- **WHEN** the process ends at any step of setting the old chapter aside, writing the new one or restoring the old one, and the server starts again
- **THEN** the chapter and its companion files SHALL have their content from before the resend

#### Scenario: Process ends after the new version is final
- **WHEN** the process ends while it deletes the old chapter, and the server starts again
- **THEN** the new version SHALL stay, and the rest of the old one SHALL be deleted

#### Scenario: One story cannot be recovered
- **WHEN** the files of one story cannot be moved back at the start
- **THEN** the server SHALL log an error, recover the other stories and start

#### Scenario: Directory that cannot be read
- **WHEN** the data directory contains a directory that the server may not read, such as `lost+found`
- **THEN** the server SHALL recover the other stories and start
