# Spec Delta

## ADDED Requirements

### Requirement: Variables of the system prompt template

The system prompt template (`system.md`) SHALL receive these variables from the server: `previous_context` (array of strings), `user_input` (string), `isFirstRound` (boolean), `plugin_fragments` (array of strings), `series_name` and `story_name` (strings), `lore_all` (string), dynamic `lore_<tag>` (string, one per unique tag), `lore_tags` (string[]), the `promptFragments` variables of enabled plugins, and dynamic variables from their `getDynamicVariables()`.

#### Scenario: All variables passed to template
- **WHEN** the system prompt is rendered
- **THEN** the Vento template SHALL receive all variable categories: `previous_context`, `user_input`, `isFirstRound`, `plugin_fragments`, `series_name`, `story_name`, `lore_all`, dynamic `lore_<tag>` variables, `lore_tags`, and plugin-provided dynamic variables
- **AND** plugin-provided dynamic variables SHALL be spread into the template context alongside the core variables

#### Scenario: user_input is the raw user message

- **WHEN** the system prompt is rendered for a user turn
- **THEN** `user_input` SHALL contain the raw user message, unmodified

#### Scenario: previous_context is empty on first round
- **GIVEN** no chapters with non-empty content exist
- **WHEN** the system prompt template is rendered
- **THEN** `isFirstRound` SHALL be `true` and `previous_context` SHALL be an empty array

#### Scenario: previous_context contains stripped chapters without compaction
- **WHEN** chapters with content exist and the context-compaction plugin is not active
- **THEN** `previous_context` SHALL contain one string per chapter, ordered numerically, with tags registered by all active plugins' `promptStripTags` (for example `user-message` for `user_message`) already removed
- **AND** each element SHALL be full stripped chapter content identical to legacy behavior

#### Scenario: previous_context contains tiered content with compaction
- **WHEN** chapters with content exist and the context-compaction plugin is active with summaries available
- **THEN** `previous_context` SHALL contain: an optional global summary element (wrapped in `<story_summary>` tags containing concatenated chapter summaries), full stripped text for chapters without summaries as fallback, and full stripped text for recent chapters within the L2 window — all ordered numerically
- **AND** each element SHALL be either full chapter text (for recent chapters, after tag stripping) or a formatted summary string (for older chapters processed by context compaction)
- **AND** the global summary element SHALL concatenate all extracted chapter summaries in chronological order

#### Scenario: plugin_fragments contains plugin contributions
- **WHEN** enabled plugins declare `promptFragments` without a `variable`
- **THEN** `plugin_fragments` SHALL contain the text of every such fragment, ordered by priority

#### Scenario: plugin_fragments is empty when no plugins contribute
- **WHEN** no enabled plugin declares such a fragment
- **THEN** `plugin_fragments` SHALL be an empty array

#### Scenario: series_name available in template context
- **WHEN** the system prompt is rendered for series "fantasy" and story "quest"
- **THEN** `series_name` SHALL be the string "fantasy"
- **AND** it SHALL be the display name of the series, i.e. the directory name of the series folder

#### Scenario: story_name available in template context
- **WHEN** the system prompt is rendered for series "fantasy" and story "quest"
- **THEN** `story_name` SHALL be the string "quest"
- **AND** it SHALL be the display name of the story, i.e. the directory name of the story folder

#### Scenario: series_name and story_name are empty strings when not applicable
- **WHEN** the system prompt is rendered without a selected story context (e.g., no story selected)
- **THEN** `series_name` SHALL be an empty string and `story_name` SHALL be an empty string

#### Scenario: lore_all contains all in-scope passages
- **WHEN** lore passages exist within the current story scope
- **THEN** `lore_all` SHALL contain the concatenated content of all in-scope lore passages

#### Scenario: lore_<tag> variables for each unique tag
- **WHEN** lore passages have various tags applied
- **THEN** the template SHALL receive one `lore_<tag>` variable per unique effective tag, containing the concatenated content of passages matching that specific tag

#### Scenario: lore_tags contains all unique tags
- **WHEN** lore passages exist with tags
- **THEN** `lore_tags` SHALL be an array containing all unique effective tags across in-scope passages

#### Scenario: Empty lore variables when no lore exists
- **WHEN** no lore passages exist within the current story scope
- **THEN** `lore_all` SHALL be an empty string, no `lore_<tag>` variables SHALL exist, and `lore_tags` SHALL be an empty array

### Requirement: Structure of the system prompt template

The `system.md` template SHALL use Vento syntax to control all prompt structure: iterating `previous_context` into `<previous_context>` tags and conditionally rendering `<start_hints>` when `isFirstRound` is `true`. It SHALL produce the complete `messages` array sent upstream via `{{ message <role> }}` blocks, SHALL inject world-building through lore variables, and SHALL render plugin fragments in an injection section.

#### Scenario: Previous context rendering
- **WHEN** `previous_context` contains chapter entries
- **THEN** the rendered template SHALL contain each chapter wrapped in `<previous_context>` tags in order

#### Scenario: First round start hints
- **WHEN** `isFirstRound` is `true`
- **THEN** the rendered template SHALL include `<start_hints>` content with writing guidance

#### Scenario: Subsequent round without start hints
- **WHEN** `isFirstRound` is `false`
- **THEN** the rendered template SHALL NOT include `<start_hints>` content

#### Scenario: Plugin prompt fragments rendered
- **WHEN** `plugin_fragments` contains entries (strings)
- **THEN** the rendered template SHALL include each entry in the plugin prompt injection section

#### Scenario: No plugin prompt fragments
- **WHEN** `plugin_fragments` is an empty array
- **THEN** the plugin prompt injection section SHALL be empty or omitted, and the rest of the template SHALL render normally

#### Scenario: Plugin prompt ordering preserved
- **WHEN** `plugin_fragments` contains multiple entries ordered by priority
- **THEN** the rendered template SHALL include the plugin prompt fragments in the same order as they appear in the `plugin_fragments` array

#### Scenario: Lore content injection using lore_all
- **WHEN** the template uses `{{ lore_all }}` for world-building content
- **THEN** the rendered template SHALL include all concatenated lore passage content at the specified location
- **AND** world-building content SHALL be injected through lore variables, not through a `scenario` variable

#### Scenario: Selective lore injection using tag-specific variables
- **WHEN** the template uses `{{ lore_<tag> }}` variables for specific topics
- **THEN** the rendered template SHALL include only the lore content matching those specific tags

#### Scenario: Dynamic tag processing
- **WHEN** the template iterates over `{{ lore_tags }}`
- **THEN** the rendered template SHALL process each unique tag dynamically and MAY access corresponding `lore_<tag>` content

#### Scenario: No lore content available
- **WHEN** no lore passages exist within scope
- **THEN** the template SHALL render normally without lore content, and lore variables SHALL be empty or omitted as appropriate

#### Scenario: Template emits multi-turn messages
- **WHEN** the template emits a `{{ message "system" }}…{{ /message }}` followed by a `{{ message "assistant" }}…{{ /message }}` followed by `{{ message "user" }}{{ user_input }}{{ /message }}`
- **THEN** the assembled `messages` array SHALL contain exactly three messages in that role order, with their respective rendered contents
- **AND** the template SHALL emit its message blocks via the `{{ message <role> }} … {{ /message }}` syntax defined by the `vento-message-tag` capability

#### Scenario: Top-level content becomes system messages

- **GIVEN** a template whose content outside any `{{ message }}` block is interleaved with author-emitted role-tagged message blocks
- **WHEN** the prompt is assembled
- **THEN** the top-level content SHALL become one or more `system`-role messages, interleaved in lexical source order with the author-emitted role-tagged messages

#### Scenario: Request always ends on a user turn

- **WHEN** the template renders a final `{{ message "user" }}{{ user_input }}{{ /message }}` block (or places `{{ user_input }}` inside an equivalent `{{ message "user" }}` block)
- **THEN** the assembled `messages` array SHALL end with that user-role message
- **AND** the server SHALL NOT auto-append a user message outside the template

#### Scenario: Plugin prompt section placement and role binding

- **GIVEN** the template's plugin prompt injection section, which iterates over the `plugin_fragments` array
- **WHEN** the prompt is assembled
- **THEN** the section SHALL appear after the core prompt sections and before the final user turn
- **AND** the author MAY wrap the plugin-fragments loop in a `{{ message "<role>" }}` block to bind the fragments to that role, or leave it at top level so fragments are absorbed into the surrounding system content

#### Scenario: Template missing user message produces error
- **WHEN** the rendered template emits no `user`-role message anywhere (neither inside a `{{ message "user" }}` block nor as auto-appended content)
- **THEN** `renderSystemPrompt()` SHALL return a Vento error with the `multi-message:no-user-message` variant and the server SHALL NOT call the upstream LLM API

### Requirement: Optional prompt sections come from plugin variables

`system.md` SHALL take its optional sections from variables that built-in plugins provide: the opening guidance from `{{ start_hints }}` (`start-hints`) inside the `{{ if isFirstRound }}` block, the instruction to think first from `{{ think_before_reply }}` (`thinking`), and the instruction to summarise the chapter from `{{ context_compaction }}` (`context-compaction`).

#### Scenario: Start hints appear in the first round only
- **WHEN** `system.md` is rendered with the `start-hints` plugin loaded
- **THEN** the output SHALL contain the text of the plugin's fragment if `isFirstRound` is true
- **AND** it SHALL NOT contain that text if `isFirstRound` is false

#### Scenario: Functional output with no plugins loaded
- **WHEN** no plugins are loaded (all plugin variables resolve to empty strings)
- **THEN** `system.md` SHALL still contain the core storytelling instructions: formatting rules (inside `<formatting>`), language instructions (inside `<language>`), game instructions (inside `<game_instructions>`), and writing guidelines (inside `<writing_guidelines>`)
- **AND** the rendered prompt SHALL be sufficient for the LLM to produce a Traditional Chinese interactive fiction response

## MODIFIED Requirements

### Requirement: Core prompt sections MUST NOT be extracted into plugins

The `system.md` template defines the system's identity as a Traditional Chinese interactive fiction engine. Its formatting rules, language instructions, game instructions, and writing guidelines SHALL remain hardcoded in `system.md` and MUST NOT be extracted into plugins. Of the prose in `system.md`, only optional/creative-direction sections (think-before-reply, start-hints) MAY be extracted into plugins.

#### Scenario: System functions without plugins
- **WHEN** `plugins/` directory does not exist or contains no plugins
- **THEN** `system.md` SHALL still contain all 4 core sections (formatting, language, game instructions, writing guidelines) as hardcoded prose
- **AND** the rendered prompt SHALL be sufficient for the LLM to produce a Traditional Chinese interactive fiction response with proper formatting, correct language, game-appropriate behavior, and acceptable literary quality

#### Scenario: Each core section is load-bearing

- **GIVEN** the four core sections in `system.md`
- **WHEN** the LLM renders a response
- **THEN** the formatting rules SHALL define the output conventions for emphasis, dialogue, thoughts, and narration, so fiction output has distinct `dialogue/thoughts/narration` styling
- **AND** the language instructions SHALL specify Traditional Chinese (`正體中文`) and punctuation width, so the LLM does not default to English
- **AND** the game instructions SHALL define the interactive fiction/text adventure mode, so the system is not a generic chatbot
- **AND** the writing guidelines SHALL establish the minimum fiction quality standard (literary style, scene transitions, show-don't-tell, dialogue-driven narrative)

#### Scenario: Only creative-direction sections are optional

- **GIVEN** the optional/creative-direction sections (think-before-reply, start-hints)
- **WHEN** they are extracted into plugins and disabled
- **THEN** disabling them SHALL NOT break the system's core function, and a meaningful Traditional Chinese interactive fiction response SHALL still be produced

### Requirement: Documentation removes set / include examples

The `docs/author/prompt-template.md` document SHALL NOT contain examples that use `{{ set ... }}`, `{{ /set }}`, or `{{ include "..." }}`. The document SHALL contain a top-level warning that these constructs are forbidden, with guidance to use named variables, plugin `promptFragments`, or `getDynamicVariables()` instead.

#### Scenario: Forbidden examples are absent

- **WHEN** a reader greps `docs/author/prompt-template.md` for `{{ set ` or `{{ include `
- **THEN** no occurrences are found

#### Scenario: Warning paragraph present

- **WHEN** a reader opens `docs/author/prompt-template.md`
- **THEN** there is a paragraph explicitly stating that `set` / `/set` / `include` are not supported and pointing to the alternative injection mechanisms

## REMOVED Requirements

### Requirement: Template variables
**Reason**: It names a variable `plugin_prompts` that does not exist, and describes the `state` and `threshold-lord` plugins, which are not part of this repository.
**Migration**: "Variables of the system prompt template" keeps everything that applies here.

### Requirement: Template prompt structure
**Reason**: It requires a block for `status_data`, a variable of the `state` plugin, which `system.md` does not contain, and attributes fragments to plugin names although the template receives plain strings.
**Migration**: "Structure of the system prompt template" keeps everything that applies here.

### Requirement: Template variable references for extracted prompt sections
**Reason**: It describes the edit that extracted the sections, by line numbers of a former `system.md`, and requires variables of plugins that are not part of this repository.
**Migration**: "Optional prompt sections come from plugin variables" keeps what applies here.

### Requirement: Enhanced existing plugin prompt fragments
**Reason**: `threshold-lord` is not part of this repository, and `thinking` provides its variable through `getDynamicVariables()` and not through `promptFragments`.
**Migration**: `thinking-plugin` describes the variable of `thinking`.
