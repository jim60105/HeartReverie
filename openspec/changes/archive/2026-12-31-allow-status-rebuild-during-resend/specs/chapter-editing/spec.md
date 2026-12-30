# Spec Delta

## ADDED Requirements

### Requirement: The status file may be rebuilt during a resend

While a resend is pending, the server SHALL accept a new `current-status.yaml` in the story directory if it is a regular file with one link. Completion SHALL keep it. Rollback and recovery SHALL replace it with the version from before the resend, or remove it if there was none. This exception SHALL NOT apply to any other file.

#### Scenario: Plugin rebuilds the status and the resend completes
- **WHEN** a `prompt-assembly` handler writes `current-status.yaml` during a resend that then completes
- **THEN** the new chapter SHALL be committed and the rebuilt status SHALL stay

#### Scenario: Plugin rebuilds the status and the resend fails
- **WHEN** a `prompt-assembly` handler writes `current-status.yaml` and the resend then fails or is aborted
- **THEN** every file of the story SHALL have its content from before the resend, and a following resend SHALL be accepted

#### Scenario: No status before the resend
- **WHEN** the story had no `current-status.yaml`, a plugin writes one during a resend, and the resend fails
- **THEN** the story SHALL again have no `current-status.yaml`

#### Scenario: Restart with a rebuilt status
- **WHEN** a writable server starts with an authenticated pending resend and a rebuilt `current-status.yaml`
- **THEN** it SHALL restore the story from before the resend and accept further writes

#### Scenario: Unsafe entry at the status path
- **WHEN** a pending resend finds a link, a directory or a file with several hard links that it did not create at `current-status.yaml`
- **THEN** recovery SHALL fail without changing any story file or backup

## MODIFIED Requirements

### Requirement: A resend replaces the last chapter only when it completes

A resend SHALL replace chapter N on either transport only when its transaction completes with a normal answer or an accepted incomplete answer. Prompt assembly, hooks and chapter listing SHALL exclude the old version during generation. The generation lock SHALL cover set-aside through commit or rollback, including any failed recovery attempt.

#### Scenario: Completed resend
- **GIVEN** a story with the chapters 1 and 2 and their companion files
- **WHEN** a resend completes
- **THEN** `002.md` SHALL contain only the new version, the files of chapter 1 SHALL be unchanged, and `_usage.json` SHALL contain no record of the old chapter 2

#### Scenario: What the prompt is built from
- **WHEN** a resend builds the prompt
- **THEN** the story directory SHALL contain neither `002.md`, `002-state.yaml`, `002-state-diff.yaml` nor the `current-status.yaml` from before the resend, and `_usage.json` SHALL contain no record of chapter 2
- **AND** a plugin MAY rebuild `current-status.yaml` from the remaining chapters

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

### Requirement: Interrupted resends are recovered

A writable server SHALL recover authenticated pending resends before accepting requests, restoring originals before commit and keeping replacements after commit. It SHALL follow no links and leave unverified state untouched. Failure in one story SHALL be logged without blocking startup or other stories. Chat and continue SHALL retry recovery under lock before proceeding. Reader-only startup SHALL NOT perform recovery.

#### Scenario: Process ends at any point before the new version is final
- **WHEN** the process ends during an owned resend at any step of setting the old chapter aside, writing the new one or restoring the old one, and the server starts again
- **THEN** the chapter and its companion files SHALL have their content from before the resend

#### Scenario: Process ends after the new version is final
- **WHEN** the process ends during authenticated cleanup while it deletes the old chapter, and the server starts again
- **THEN** the new version SHALL stay, and the rest of the old one SHALL be deleted

#### Scenario: One story cannot be recovered
- **WHEN** the files of one story cannot be moved back at the start
- **THEN** the server SHALL log an error, recover the other stories and start

#### Scenario: Directory that cannot be read
- **WHEN** the data directory contains a directory that the server may not read, such as `lost+found`
- **THEN** the server SHALL recover the other stories and start

#### Scenario: Directory name is insufficient
- **WHEN** either reserved name holds a link, unrelated data, legacy files, a forged marker, or a record copied from another story
- **THEN** startup, retry and a new resend SHALL preserve every entry and link target without moving or deleting anything in that story

#### Scenario: Invalid inventory
- **WHEN** an otherwise recognized transaction contains an unexpected entry, changed backup, ambiguous duplicate chapter, unsafe destination other than a rebuilt status file, or invalid phase
- **THEN** recovery SHALL fail before changing any story file or cleaning any backup, even when the inconsistency occurs at the last item

#### Scenario: Read-only restart
- **WHEN** a reader-only server starts with pending or committed work
- **THEN** all recovery evidence and story files SHALL remain unchanged

#### Scenario: Replacement cannot be verified
- **WHEN** committed cleanup finds the replacement missing, linked, substituted or modified
- **THEN** it SHALL preserve the remaining original files and recovery record without restoring over the live destination

#### Scenario: Recovery outside public listings
- **WHEN** a valid dot-prefixed story omitted from public listings has an authenticated pending record
- **THEN** writable startup SHALL recover it before listening

#### Scenario: Preparation loses a destination
- **WHEN** a destination becomes occupied after an earlier original moved and before preparation returns
- **THEN** the server SHALL preserve the occupant, restore every provably restorable original if the inventory is safe, and otherwise retain recovery evidence and block writes
