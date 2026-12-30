# Vento Prompt Template

## Purpose

Defines the template variable contract and prompt structure requirements for the Vento-based system prompt template (`playground/_prompts/system.md`). This spec governs what variables the server passes to the template and how the template uses them to construct the complete prompt output.

## Requirements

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

### Requirement: Core prose sections are wrapped in named XML containers

The four core prose sections of `HeartReverie/system.md` (formatting rules, language instructions, game-instructions paragraph, writing guidelines bullets) SHALL each be wrapped in a same-named open/close XML tag pair — `<formatting>`, `<language>`, `<game_instructions>`, `<writing_guidelines>`. They SHALL keep their previous order and positions inside the same outer `{{ message "system" }}` block. Dynamic-content sections SHALL NOT receive new wrappers.

#### Scenario: All four wrappers present in default `system.md`

- **WHEN** the default `HeartReverie/system.md` template is read
- **THEN** it SHALL contain matching open/close pairs for every one of `<formatting>`, `<language>`, `<game_instructions>`, `<writing_guidelines>` (one of each), with the open tag preceding its close tag, and the four pairs SHALL appear in the listed order
- **AND** each pair SHALL make its section individually addressable by name
- **AND** all four pairs SHALL sit at their previous positions inside the same outer `{{ message "system" }}` … `{{ /message }}` block

#### Scenario: Wrapped prose is preserved verbatim

- **WHEN** the substring between each open/close pair is extracted
- **THEN** for `<formatting>`, the substring SHALL contain the literal text `***Emphasize***`, `**\"Dialogue\"**`, `*Thoughts*`, and a line stating the narration has no styling
- **AND** for `<formatting>`, the original `# Formatting:` heading SHALL remain inside the wrapper
- **AND** for `<language>`, the substring SHALL contain the original `# Language:` heading, the literal `總是使用正體中文。`, and the punctuation-width rule
- **AND** for `<game_instructions>`, the substring SHALL contain the prose that was previously inside the `[GAME INSTRUCTIONS: ...]` line, with no surrounding `[GAME INSTRUCTIONS: ` prefix and no trailing `]`, and every other character preserved byte-identically
- **AND** for `<writing_guidelines>`, the substring SHALL contain the original `# Writing guidelines:` heading and its eight `- ALWAYS …` / `- Craft …` bullets, including at least `- ALWAYS make sure your response to extended over 20 lines, and pause the story at an appropriate point as it unfolds.`

#### Scenario: Dynamic-content sections remain un-wrapped

- **WHEN** the default `HeartReverie/system.md` template is read
- **THEN** the lines containing `# STORY SERIES` and `{{ series_name }}` SHALL NOT be enclosed by any new XML wrapper introduced by this change
- **AND** the lines containing `# SCENARIO` and `# CHARACTER DESCRIPTION` SHALL NOT receive new XML wrappers either
- **AND** the existing `<scenario>` … `</scenario>` wrapper around the character description SHALL remain present and unmodified
- **AND** the existing `<scenario>...</scenario>` wrapper around the character description SHALL NOT receive a new XML wrapper

### Requirement: Strict SSTI whitelist forbids set, /set, include, and JS-escape tokens

The Vento template validator (`validateTemplate()`) SHALL classify any of the following tokens as `vento.unsafe-expression` errors and SHALL reject them at PUT-time, plugin-load-time, and render-time alike: `{{ set ... }}`, `{{ /set }}`, `{{ include "..." }}`, and any `{{> jsExpression }}`. The validator SHALL NOT be relaxed to support these constructs in any plugin or main-template context.

#### Scenario: set is rejected

- **WHEN** any consumer invokes `validateTemplate("{{ set x = 1 }}foo{{ /set }}")`
- **THEN** the result includes an offending fragment for `set`
- **AND** any caller passing that template to `PUT /api/templates`, `POST /api/templates/lint`, or `PluginManager.getPromptVariables()` is rejected with an error

#### Scenario: include is rejected

- **WHEN** any consumer invokes `validateTemplate('{{ include "./x.md" }}')`
- **THEN** the result includes an offending fragment for `include`

#### Scenario: JS-escape token is rejected

- **WHEN** any consumer invokes `validateTemplate("{{> someJsExpression() }}")`
- **THEN** the result includes an offending fragment for `{{>`

### Requirement: Lint pipeline uses compile() AST path

The engine SHALL expose `ventoEnv.compile(source, filename?, defaults?): VentoTemplate` (synchronous), typed by the declarations that the `ventojs` package ships, and the lint pipeline SHALL use `compile()` rather than `runString()` to collect parse-time diagnostics. The lint SHALL compile only sources that pass `validateTemplate()`. The pipeline SHALL pass the compiled template on to later steps, such as the check of the variables.

#### Scenario: compile() catches parse-time SourceError

- **GIVEN** a template that passes the check and includes nested `{{ message }}` blocks
- **WHEN** the lint pipeline calls `ventoEnv.compile(source, "<lint>")` (sync)
- **THEN** the call throws a `SourceError` whose `name === "SourceError"`
- **AND** the lint pipeline maps this to a `vento.message-nested` diagnostic

#### Scenario: compile() does not invoke filesystem IO

- **WHEN** the lint pipeline compiles a template that passes the check and references variables it does not have
- **THEN** the call throws a parse error OR returns a compiled template, which the pipeline does not call
- **AND** no filesystem reads occur, because only the in-memory source is compiled

#### Scenario: Refused source

- **WHEN** `validateTemplate()` refuses the source that the lint pipeline receives
- **THEN** the pipeline SHALL NOT call `compile()`

### Requirement: Lore passage templates are lintable via lore: path

The lint and preview pipelines SHALL accept template paths of the form `lore:global:<rel>`, `lore:series:<series>:<rel>`, and `lore:story:<series>:<story>:<rel>`, mirroring the three lore scopes resolved by `resolveLoreVariables()`. The variable catalog for `lore:` paths SHALL contain ONLY first-pass snapshot variables (`lore_*` + `series_name` + `story_name`) and SHALL NOT include plugin promptFragment variables, mirroring the engine's actual lore render order.

#### Scenario: Lore lint uses first-pass catalog

- **WHEN** the caller posts `POST /api/templates/lint` with `templatePath: "lore:series:demo:characters/alice.md"`
- **THEN** the variable catalog used for `vento.unknown-variable` checks contains `lore_*`, `series_name`, and `story_name`
- **AND** does NOT contain any plugin-fragment variable
- **AND** does NOT contain `user_input`, `previous_context`, or `plugin_fragments`

#### Scenario: Lore preview returns markdown body, not messages

- **WHEN** the caller posts `POST /api/templates/preview` with `templatePath: "lore:series:demo:characters/alice.md"`
- **THEN** the response `kind` is `"markdown"`
- **AND** `content` contains the rendered markdown string
- **AND** the response does NOT contain a `messages[]` array

### Requirement: Documentation removes set / include examples

The `docs/author/prompt-template.md` document SHALL NOT contain examples that use `{{ set ... }}`, `{{ /set }}`, or `{{ include "..." }}`. The document SHALL contain a top-level warning that these constructs are forbidden, with guidance to use named variables, plugin `promptFragments`, or `getDynamicVariables()` instead.

#### Scenario: Forbidden examples are absent

- **WHEN** a reader greps `docs/author/prompt-template.md` for `{{ set ` or `{{ include `
- **THEN** no occurrences are found

#### Scenario: Warning paragraph present

- **WHEN** a reader opens `docs/author/prompt-template.md`
- **THEN** there is a paragraph explicitly stating that `set` / `/set` / `include` are not supported and pointing to the alternative injection mechanisms

### Requirement: chapter_number is catalog-visible

The lint variable catalog SHALL include `chapter_number` (type `number`, source `core`) for `kind: "plugin-fragment"` and for no other kind, because `renderSystemPrompt()` passes it to plugin promptFragments only.

#### Scenario: Plugin-fragment lint catalog includes chapter_number

- **GIVEN** a plugin promptFragment whose source references `{{ chapter_number }}`
- **WHEN** `POST /api/templates/lint` runs against that fragment
- **THEN** the response `diagnostics[]` does not contain a `vento.unknown-variable` warning naming `chapter_number`

#### Scenario: Other templates do not receive chapter_number

- **WHEN** `system.md` contains `{{ chapter_number }}` and is linted
- **THEN** `diagnostics[]` SHALL contain a `vento.unknown-variable` warning naming `chapter_number`

#### Scenario: Preview fixture defaults chapter_number to 1

- **WHEN** `fixtureToContext({})` is invoked with an empty fixture
- **THEN** the returned context contains `chapter_number: 1`
- **AND** `injected[]` lists `"chapter_number"`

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

### Requirement: Allowed pipe filters

In a variable tag, `validateTemplate()` SHALL accept after `|>` only the names in the constant `TEMPLATE_FILTERS`: the filters that the Vento engine registers, and string methods that take no argument, return a string and leave the value unchanged. It SHALL refuse an expression with any other name after `|>`, and the error SHALL name the refused filters and the allowed ones. The variable catalog of the template lint and the completion of the code editor SHALL offer the same names.

#### Scenario: Allowed filters
- **WHEN** a template contains `{{ user_input |> trim |> toUpperCase }}`
- **THEN** `validateTemplate()` SHALL return no error, and the template lint SHALL report no unknown variable

#### Scenario: Filter that is not on the list
- **WHEN** a template contains `{{ user_input |> upper }}`, alone or in a chain with allowed filters
- **THEN** `validateTemplate()` SHALL return one error for the expression, which contains the position, the name `upper` and the names of the allowed filters
- **AND** the template lint SHALL show this error with the rule `vento.unsafe-expression`

#### Scenario: Completion in the code editor
- **WHEN** the user asks for a completion after `|>` in the code editor
- **THEN** the editor SHALL offer exactly the allowed filters

### Requirement: Names in template tags

`validateTemplate()` SHALL refuse a name that cannot be a variable of the template, wherever a tag uses a name for a value: alone, at the head of a filter chain, as an operand of `for`, `if` or `message`, and as a loop variable. Such names are the reserved names of the Vento engine, all names of the global object except `name`, those on `Object.prototype`, the data variable, and the block tag `echo`. The error SHALL name what it refuses. `if true` and `if false` SHALL stay allowed.

#### Scenario: Name of a global
- **WHEN** a template contains `{{ process }}`, `{{ process |> trim }}`, `{{ if process }}`, `{{ message process }}`, `{{ for x of process }}` or `{{ for process of items }}`
- **THEN** `validateTemplate()` SHALL return one error for the tag, which contains the position and the name `process`
- **AND** the template lint SHALL show this error with the rule `vento.unsafe-expression`

#### Scenario: Other names that are no variables
- **WHEN** a tag uses `this`, `it`, `echo`, `constructor` or an inherited name of the global object in the same way
- **THEN** `validateTemplate()` SHALL return an error that contains the name

#### Scenario: Internal name
- **WHEN** a tag contains a name that starts with `__`, such as `{{ __messageState }}`
- **THEN** `validateTemplate()` SHALL return an error that contains the name as the reason

#### Scenario: Name that the engine looks up in the data
- **WHEN** a template contains `{{ name }}`
- **THEN** `validateTemplate()` SHALL return no error, even in a runtime that has a global `name`

#### Scenario: Variables of the server
- **WHEN** a template uses the variables that the variable catalog lists for the core and the built-in plugins
- **THEN** `validateTemplate()` SHALL return no error for them

#### Scenario: Constant condition
- **WHEN** a template contains `{{ if false }}` or `{{ if true }}`
- **THEN** `validateTemplate()` SHALL return no error for the tag

#### Scenario: Loop tags
- **WHEN** a template contains `{{ break }}` or `{{ continue }}` inside a loop
- **THEN** `validateTemplate()` SHALL return no error for the tag

### Requirement: Loops do not call functions

The template engine SHALL NOT call a function that is the operand of a `for` loop. Such a loop SHALL produce no output.

#### Scenario: Function in the template data
- **WHEN** a template iterates over a variable whose value is a function
- **THEN** the function SHALL NOT be called, and the loop SHALL produce no output

#### Scenario: Function inside an object
- **WHEN** a template iterates over an object, and a loop inside it iterates over a member that is a function
- **THEN** the function SHALL NOT be called, and the loop over the other members SHALL work as before

### Requirement: Comment tags

`validateTemplate()` SHALL accept a tag as a comment only when `#` directly follows `{{`. These are the tags that the Vento engine treats as comments.

#### Scenario: Comment
- **WHEN** a template contains `{{# note #}}`
- **THEN** `validateTemplate()` SHALL return no error

#### Scenario: Tag with a space before the hash sign
- **WHEN** a template contains `{{ # note }}`
- **THEN** `validateTemplate()` SHALL return an error for the tag

### Requirement: Trim markers

`validateTemplate()` SHALL accept a `-` as a trim marker only when it directly follows `{{` or directly precedes `}}`. These are the places where the Vento engine treats it as one.

#### Scenario: Trim marker
- **WHEN** a template contains `{{- user_input -}}`
- **THEN** `validateTemplate()` SHALL return no error

#### Scenario: Dash with a space beside the braces
- **WHEN** a template contains `{{ - user_input }}` or `{{ user_input - }}`
- **THEN** `validateTemplate()` SHALL return an error for the tag

### Requirement: The template check sees every tag and reads the text once

`validateTemplate()` SHALL treat the text from each `{{` to the next `}}` as a tag and continue after it. In a template that it accepts, it SHALL have checked every finished tag that Vento compiles. Its time SHALL grow in proportion to the length of the template, whatever the template contains.

#### Scenario: Same tags as the pattern
- **WHEN** a text consists of any sequence of `{`, `}` and other characters
- **THEN** the check SHALL find the tags, with their content and position, that the pattern `/\{\{([\s\S]*?)\}\}/g` finds

#### Scenario: Comparison with Vento
- **WHEN** the check accepts a template with braces, quotes, backticks, comments, filters, line breaks or allowed tags in any order, and its last tag is closed
- **THEN** every tag that the tokenizer of Vento returns, together with its filters, SHALL be one that the check has seen

#### Scenario: Many tags without an end
- **WHEN** a template repeats `{{ a ` 100,000 times
- **THEN** the check SHALL finish within two seconds
