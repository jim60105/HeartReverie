# Lore Vento Rendering

## Purpose

Defines how lore passage content is rendered through the Vento template engine before being used as template variable values, enabling inter-lore references and core variable usage within passages.

## Requirements

### Requirement: Vento rendering of lore passage content

Lore passage content SHALL be rendered through the Vento template engine before being used as template variable values. This enables passages to use Vento syntax (e.g., `{{ lore_character }}`, `{{ series_name }}`) to reference other lore variables and core template variables within their content.

#### Scenario: Lore passage references another lore variable
- **WHEN** a lore passage tagged "scenario" contains `{{ lore_character }}` in its content and a passage tagged "character" exists with content "Alice the Brave"
- **THEN** the rendered `lore_scenario` variable SHALL contain "Alice the Brave" in place of the `{{ lore_character }}` reference

#### Scenario: Lore passage references a core variable
- **WHEN** a lore passage contains `{{ series_name }}` in its content and the current series is "fantasy"
- **THEN** the rendered passage content SHALL contain "fantasy" in place of the `{{ series_name }}` reference

#### Scenario: Plain passage without Vento syntax
- **WHEN** a lore passage contains no Vento template syntax (no `{{ }}` references)
- **THEN** the passage content SHALL be returned unchanged, identical to pre-rendering behavior

### Requirement: Two-pass rendering strategy

Lore variable generation SHALL use a two-pass strategy. The first pass SHALL collect every passage body into the initial lore variable names and raw concatenated values. The second pass SHALL render each individual passage body through Vento against an immutable snapshot of the first-pass lore variables plus core variables; the snapshot SHALL NOT change during iteration. Lore variables (`lore_all`, `lore_<tag>`) SHALL then be re-generated from the rendered bodies.

#### Scenario: Two-pass produces correct inter-lore references via per-passage rendering
- **WHEN** passage A (tagged "scenario") contains `The world of {{ series_name }}: {{ lore_character }}` and passage B (tagged "character") contains "Alice the Brave" and the current series is "fantasy"
- **THEN** the first pass produces raw `lore_scenario` = `The world of {{ series_name }}: {{ lore_character }}` and raw `lore_character` = "Alice the Brave"; the second pass renders passage A's body individually using the immutable first-pass snapshot, resolving it to "The world of fantasy: Alice the Brave"; passage B's body renders unchanged; lore variables are then re-generated from the rendered passage bodies

#### Scenario: Circular reference handling with immutable snapshot
- **WHEN** passage A (tagged "alpha") contains `{{ lore_beta }}` and passage B (tagged "beta") contains `{{ lore_alpha }}`
- **THEN** during the second pass, both passages are rendered against the same immutable first-pass snapshot: passage A resolves `{{ lore_beta }}` to passage B's raw content `{{ lore_alpha }}`, and passage B resolves `{{ lore_alpha }}` to passage A's raw content `{{ lore_beta }}` — both sides see the other's raw first-pass content because the snapshot is never modified during iteration; the system SHALL NOT enter an infinite loop or raise an error

#### Scenario: Core variables available during second pass
- **WHEN** a lore passage contains `{{ story_name }}` and the current story is "quest"
- **THEN** the second pass SHALL resolve `{{ story_name }}` to "quest" because core variables are included in the rendering context

#### Scenario: Re-generated lore variables keep separators and priority sorting
- **WHEN** the individually-rendered passage bodies are concatenated into `lore_all` and `lore_<tag>` after the second pass
- **THEN** the concatenation SHALL use the same separators and priority sorting as before Vento rendering

### Requirement: Graceful error handling for rendering failures

Rendering errors in individual lore passages SHALL NOT prevent other passages from rendering successfully. When a passage fails to render through Vento (e.g., due to syntax errors or undefined variable references), the system SHALL use the raw (unrendered) passage content as a fallback for that individual passage. After all passages have been rendered (or fallen back), lore variables SHALL be re-generated from the resulting passage bodies — mixing rendered and raw content as needed.

#### Scenario: Rendering error in one passage does not break others
- **WHEN** passage A contains invalid Vento syntax `{{ invalid( }}` and passage B contains valid content "World rules"
- **THEN** `lore_all` SHALL contain the raw content of passage A (with the invalid syntax preserved) concatenated with the correctly rendered content of passage B

#### Scenario: Undefined variable reference falls back to raw content
- **WHEN** a lore passage contains `{{ nonexistent_var }}` which is not defined in the rendering context
- **THEN** the system SHALL fall back to the raw passage content for that passage rather than propagating the error

#### Scenario: All passages fail to render
- **WHEN** all lore passages contain rendering errors
- **THEN** all passages SHALL fall back to their raw content, and the lore variables SHALL still be generated with raw content — the system SHALL NOT fail entirely

### Requirement: SSTI revalidation before lore passage rendering

Before `ventoEnv.runString()` on a lore passage body, the system SHALL revalidate it against the Vento SSTI whitelist via `validateTemplate()`. A body failing validation SHALL NOT be executed; its raw content SHALL be used for that passage and a `warn`-level log SHALL be emitted. This defense-in-depth control is independent of write-path validation in the `lore-api` capability, so a body reaching disk by any route cannot execute code at render time.

#### Scenario: Unsafe lore body is used raw and never executed at render time
- **WHEN** a lore passage body on disk contains `{{ Deno.env.toObject() |> JSON.stringify }}` and prompt assembly resolves lore variables
- **THEN** the system SHALL detect the body fails `validateTemplate()`, SHALL NOT call `runString()` on it, SHALL use the raw body text as that passage's value, and SHALL emit a `warn` log with the passage path and reason
- **AND** no environment variables, file contents, or subprocess output SHALL appear in the rendered lore variables
- **AND** the same holds for a body reaching disk through a direct filesystem edit or as `imported/shared` lore content, not only through the `lore-api` write path

#### Scenario: Safe lore body still renders normally
- **WHEN** a lore passage body contains only whitelist-safe Vento (e.g. `{{ series_name }}` or `{{ lore_character }}`)
- **THEN** the body SHALL pass `validateTemplate()` and SHALL be rendered through `runString()` exactly as before, producing the substituted output

#### Scenario: Plain passage without Vento syntax is unaffected
- **WHEN** a lore passage body contains no `{{` sequence
- **THEN** the revalidation step SHALL be skipped and the body SHALL be returned unchanged, identical to existing behavior

### Requirement: Whitelist parity for legitimate lore constructs

Render-time SSTI enforcement SHALL NOT regress legitimate lore. The tests SHALL contain a regression corpus with every lore construct that the whitelist permits, each entry SHALL pass `validateTemplate()`, and the engine SHALL render it with matching data. If a construct that legitimate lore genuinely requires fails the whitelist, the whitelist SHALL be extended to admit it rather than disabling render-time enforcement.

#### Scenario: Regression corpus covers all whitelist-permitted constructs
- **WHEN** the regression corpus is rendered
- **THEN** it SHALL exercise at minimum simple variable references (`{{ series_name }}`, `{{ lore_<tag> }}`), chains of allowed pipe filters (`{{ ident |> trim }}`, `{{ ident |> trim |> toUpperCase }}`), `for`/`if`/`else` control flow, the constants `{{ if true }}` and `{{ if false }}`, `{{ break }}` and `{{ continue }}`, trim markers, the `{{ message ... }}` tag, and Vento comments

#### Scenario: Whitelist-permitted lore constructs still render unchanged
- **WHEN** the regression corpus of whitelist-permitted lore bodies is rendered
- **THEN** each body SHALL pass `validateTemplate()`, and the engine SHALL replace its tags without an error

#### Scenario: Message tag in a lore passage
- **WHEN** prompt assembly renders a lore passage that contains a `{{ message "user" }}` block
- **THEN** the passage SHALL pass `validateTemplate()`, and its text SHALL be used as it is, because a lore passage has no message state

#### Scenario: Pipe-filter chain in lore renders normally
- **WHEN** a lore passage body uses an allowed pipe filter such as `{{ lore_character |> toUpperCase }}`
- **THEN** the body SHALL pass `validateTemplate()` and SHALL be rendered through `runString()` rather than downgraded to raw
