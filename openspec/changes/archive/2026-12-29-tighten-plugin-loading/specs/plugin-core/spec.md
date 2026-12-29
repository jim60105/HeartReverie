# plugin-core

## MODIFIED Requirements

### Requirement: Strip tag pattern support

The system SHALL support both plain tag names and regex pattern strings of the form `/pattern/flags` in the `promptStripTags` and `displayStripTags` manifest fields. Both fields SHALL follow the same rules: the flags `i`, `m` and `s` apply only to the pattern that declares them, `g` is optional because every match is removed, and an entry that cannot be used is skipped with a warning. The frontend SHALL also skip a `displayStripTags` pattern that takes too long to match.

#### Scenario: Plain tag name (existing behavior)
- **WHEN** a `promptStripTags` entry is a plain string (no leading `/`)
- **THEN** the system SHALL remove every `<tagName>…</tagName>` block, whatever the letter case of the tag

#### Scenario: Regex pattern string
- **WHEN** a `promptStripTags` entry starts with `/` (e.g., `"/<task(?:\\s[^>]*)?>[\\s\\S]*?<\\/task>/g"`)
- **THEN** the system SHALL remove every match of the pattern between the first and the last `/`
- **AND** a block written as `<Task …>…</Task>` SHALL stay, because the pattern has no `i` flag

#### Scenario: Flags apply only to their own pattern
- **WHEN** one entry is `"/<a>.*?<\\/a>/i"` and another is `"/<b>.*?<\\/b>/s"`
- **THEN** `<A>x</A>` and a `<b>` block that spans lines SHALL be removed
- **AND** `<B>x</B>` and an `<a>` block that spans lines SHALL stay

#### Scenario: Back-references
- **WHEN** `"/(?<tag>P|Q)-\\k<tag>/"` and `"/(?<tag>R|S)-\\k<tag>/"` are entries of `promptStripTags`
- **THEN** `P-P` and `R-R` SHALL be removed, and `P-Q` SHALL stay
- **AND** an entry in either field with a numbered back-reference such as `\\1` SHALL be skipped with a warning, because the server joins all patterns into one
- **AND** an entry in either field that uses `\\k<name>` without a group of that name SHALL be skipped with a warning, and the remaining entries SHALL still work

#### Scenario: Invalid regex pattern
- **WHEN** an entry has an empty pattern, invalid regex syntax, a repeated flag, or a flag other than `g`, `i`, `m` and `s`
- **THEN** the system SHALL log a warning, skip the entry and process the remaining entries

#### Scenario: applyDisplayStrip typed function
- **WHEN** `applyDisplayStrip()` is called from a Vue component or composable
- **THEN** the function SHALL accept the text as a `string` and return the stripped text as a `string`
