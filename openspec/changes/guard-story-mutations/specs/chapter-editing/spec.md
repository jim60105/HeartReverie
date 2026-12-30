# Spec Delta

## ADDED Requirements

### Requirement: Recovery before story mutations

The server SHALL hold the story generation lock through recovery and each core mutation or branch copy. Unresolved recovery SHALL prevent the operation and any provider request. HTTP SHALL report 409 and WebSocket SHALL return the correlated operation error.

#### Scenario: Mutation after a failed restart
- **WHEN** an edit, delete-last, rewind, initialization, branch, story configuration, story lore or story template write, chat, resend, continue or plugin prompt targets unresolved state
- **THEN** the server SHALL preserve ambiguous data, perform no requested write or copy, and release its lock

#### Scenario: Retry can now restore
- **WHEN** an owned rollback can finish before the next edit
- **THEN** the edit SHALL operate on the restored chapter and survive the next restart

#### Scenario: Branch race
- **WHEN** the source or destination is locked by another operation
- **THEN** the copy SHALL fail without creating or changing a destination or releasing another operation’s lock

#### Scenario: Reader-only routes
- **WHEN** a reader-only request would otherwise run recovery
- **THEN** the server SHALL enforce existing denials before recovery and leave the story untouched

#### Scenario: Linked write target
- **WHEN** a chapter, nested lore parent, companion or branch copy source links into a different story
- **THEN** the operation SHALL refuse the linked path without modifying either story or copying linked content

### Requirement: One chapter number throughout resend

For a resend the original highest chapter number SHALL determine the rendered fragment variable, plugin chapter context and replacement number over HTTP and WebSocket. With no chapter the same request SHALL take the normal first-send path.

#### Scenario: Gap and empty predecessor
- **WHEN** a story with chapter 1, empty chapter 4 and chapter 9 resends
- **THEN** the prompt fragment, dynamic variable provider, chapter-aware hooks, file and usage SHALL target 9, history SHALL exclude 9, and 4 SHALL stay empty

#### Scenario: Empty target
- **WHEN** the highest file is empty and has a gap before it
- **THEN** resending SHALL use that file’s number and leave earlier chapters unchanged

#### Scenario: Missing or empty story
- **WHEN** a valid resend reaches a missing directory or one with zero chapters on either transport
- **THEN** the provider SHALL receive a first-round prompt and its successful answer SHALL produce chapter 1 with the ordinary success response and no replacement transaction
