## MODIFIED Requirements

### Requirement: Tag stripping on export
Exported content SHALL have all plugin-declared tags from both `promptStripTags` and `displayStripTags` across every loaded plugin manifest removed, under the same rules for names and flags as in the prompt. `PluginManager.getCombinedStripTagPatterns()` SHALL merge both fields into the regex used by the export route, while `getStripTagPatterns()` SHALL read only `promptStripTags`, so that prompt assembly keeps text that is hidden only in the reader.

#### Scenario: Prompt-strip tags removed
- **WHEN** a chapter contains `<thinking>inner monologue</thinking>` content (a `promptStripTags` tag)
- **THEN** the exported output in any format does not contain the `<thinking>` element or its inner text

#### Scenario: Display-strip tags removed
- **WHEN** a chapter contains `<imgthink>...</imgthink>` content (a `displayStripTags` tag declared by the imgthink plugin)
- **THEN** the exported output in any format does not contain the `<imgthink>` element or its inner text, matching what the reader sees in the browser

#### Scenario: User message tags removed
- **WHEN** a chapter contains `<user_message>...</user_message>` content
- **THEN** the exported output in any format does not contain the `<user_message>` element or its inner text

#### Scenario: Regex-declared tags removed
- **WHEN** a plugin declares a regex strip pattern in either `promptStripTags` or `displayStripTags`, and a chapter contains matching content
- **THEN** the exported output does not contain text matched by that pattern
