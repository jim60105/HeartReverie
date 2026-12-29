# Lore vento rendering

## MODIFIED Requirements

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
