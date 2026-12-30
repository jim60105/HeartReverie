# Spec Delta

## MODIFIED Requirements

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
- **WHEN** an otherwise recognized transaction contains an unexpected entry, changed backup, ambiguous duplicate chapter, unsafe destination or invalid phase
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
