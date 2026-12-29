# vue-component-architecture

## MODIFIED Requirements

### Requirement: RenderToken type definition

The frontend type system SHALL define and export a discriminated union `RenderToken` from a shared types module (`reader-src/src/types/index.ts`), with exactly two variants: `HtmlToken` (`type: 'html'`, `content: string`) and `VentoErrorToken` (`type: 'vento-error'`, `data: VentoErrorCardProps`). `RenderToken` SHALL NOT include plugin-specific variants; plugin content is embedded as HTML strings within `html` tokens after `frontend-render` dispatch and placeholder reinsertion.

#### Scenario: RenderToken discriminated union enables type narrowing
- **WHEN** a component iterates over a `RenderToken[]` array
- **THEN** TypeScript SHALL allow narrowing via `token.type` to access the correct data shape (`content: string` when `token.type === 'html'`, `data: VentoErrorCardProps` when `token.type === 'vento-error'`)
- **AND** `RenderToken` SHALL be `HtmlToken | VentoErrorToken`, where `HtmlToken` is `{ type: 'html'; content: string }` and `VentoErrorToken` is `{ type: 'vento-error'; data: VentoErrorCardProps }`
- **AND** `VentoErrorCardProps` SHALL contain the `message`, `source?`, `line?`, `suggestion?`, and `expressions?` fields from the vento-error-handling spec

#### Scenario: RenderToken type used by markdown renderer
- **WHEN** the `useMarkdownRenderer()` composable returns rendered output
- **THEN** the return type SHALL be `RenderToken[]` (or a `Ref<RenderToken[]>`), not a single HTML string

#### Scenario: No plugin-specific token types in RenderToken
- **WHEN** the `RenderToken` type definition is inspected
- **THEN** it SHALL contain only `html` and `vento-error` variants — no `status`, `options`, `variable`, or other plugin-specific types SHALL exist in the union
