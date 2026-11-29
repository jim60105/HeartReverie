# Dialogue Colorize Plugin

## Purpose

Built-in frontend-only plugin that visually colourizes dialogue runs (text inside supported quote pairs) in rendered chapters using the CSS Custom Highlight API, without mutating the chapter DOM, the underlying `.md` files, the prompt, or the export output.

## Requirements

### Requirement: Plugin manifest and assets

The repository SHALL ship a built-in plugin at `plugins/dialogue-colorize/`. Its `plugin.json` SHALL declare `"name": "dialogue-colorize"`, `"type": "frontend-only"`, `"frontendModule": "./frontend.js"` registering the `chapter:dom:ready` handler, and `"frontendStyles"` containing at least `"./styles.css"`; it SHALL NOT declare `tags`, `displayStripTags`, `promptFragments`, or `backendModule`.

#### Scenario: Plugin loads cleanly under standard plugin discovery
- **WHEN** the server boots with the default plugin directory and no `PLUGIN_DIR` override
- **THEN** the `PluginManager` SHALL discover `dialogue-colorize`, validate its manifest without error, register `./styles.css` for static serving at `/plugins/dialogue-colorize/styles.css`, and expose `./frontend.js` for the frontend module loader

#### Scenario: Manifest omits non-applicable fields
- **WHEN** an operator inspects `plugins/dialogue-colorize/plugin.json`
- **THEN** the file SHALL NOT declare `tags`, `displayStripTags`, `promptFragments`, or `backendModule`, and the loader SHALL still consider the plugin valid

#### Scenario: Manifest identity and documentation are exact
- **WHEN** an operator inspects `plugins/dialogue-colorize/`
- **THEN** `plugin.json`'s `name` SHALL equal the directory name `dialogue-colorize`, `type` SHALL be `frontend-only` (the type used by frontend-module-with-CSS plugins such as `response-notify`), and the directory SHALL contain `plugin.json`, `frontend.js`, `styles.css`, and `README.md` as Traditional Chinese user documentation

### Requirement: DOM-preserving highlight contract

The plugin SHALL paint dialogue runs exclusively through the CSS Custom Highlight API (`CSS.highlights`, `Highlight`, `Range`). It SHALL NOT mutate the DOM: no element insertion, removal, replacement, or reordering; no text-content changes; no mutation APIs such as `innerHTML`, `outerHTML`, `textContent =`, or `replaceWith` inside the chapter container; and no mutation of any `RenderToken.content`. Its only state SHALL be its `Highlight` instances and a `WeakMap<HTMLElement, Range[]>`.

#### Scenario: DOM tree is byte-identical before and after dispatch
- **WHEN** a chapter container's DOM tree is serialised via `container.outerHTML` before and after the plugin's `chapter:dom:ready` handler runs
- **THEN** the two serialisations SHALL be identical (no element insertions, no attribute changes, no text changes)
- **AND** no mutation of `tok.content` of any token SHALL occur

#### Scenario: Copy and paste yield original characters
- **WHEN** a user selects a coloured dialogue run (e.g., `「你好」`) in the rendered chapter and copies it to the clipboard
- **THEN** the clipboard contents SHALL be the original characters (`「你好」`) with no `<span>` wrappers or HTML entity replacements

### Requirement: Frontend hook subscription

The plugin's frontend module SHALL export `register(hooks, context)` subscribing exactly one handler to `chapter:dom:ready` and exactly one to `chapter:dom:dispose`, both at default priority (`100`); the dispose handler SHALL release container-keyed range bookkeeping. The signature SHALL match the `usePlugins.ts` dispatcher (`mod.register(frontendHooks, ctx)`). The plugin SHALL NOT subscribe to `chapter:render:after` and SHALL NOT modify any token's `.content`.

#### Scenario: Single handler registered on each correct stage
- **WHEN** the frontend bundle loads and `usePlugins` calls `mod.register(frontendHooks, …)`
- **THEN** the plugin SHALL call `hooks.register("chapter:dom:ready", handler)` exactly once AND `hooks.register("chapter:dom:dispose", handler)` exactly once, and SHALL NOT register on `chapter:render:after` or any other stage

#### Scenario: Dispose handler clears container ranges
- **WHEN** the plugin's `chapter:dom:dispose` handler is invoked with a previously-known container
- **THEN** the plugin SHALL remove every prior `Range` for that container from each suffix's `Highlight`, clear the WeakMap entry, and produce no further state for that container

### Requirement: Browser-support feature detection and fallback

At module load the plugin SHALL feature-detect the CSS Custom Highlight API, requiring `globalThis.CSS` to be an object with a `highlights` property AND `globalThis.Highlight` to be a constructor function. When the API is missing, `register()` SHALL skip subscribing and SHALL emit one informational log line via `PluginRegisterContext.logger` noting the no-op fallback is active; it SHALL NOT throw, block other plugins, or break rendering.

#### Scenario: API present — handler registers
- **WHEN** the plugin loads in a browser where `CSS.highlights` and `Highlight` are defined
- **THEN** the handler SHALL be registered on `chapter:dom:ready` and the plugin SHALL operate normally

#### Scenario: API absent — graceful no-op
- **WHEN** the plugin loads in a browser where `CSS.highlights` or `Highlight` is undefined
- **THEN** the plugin SHALL log one informational message (not warn or error), SHALL NOT register any hook handler, and the rendered chapter SHALL display correctly with original quote characters but without dialogue colour

### Requirement: Quote pair set, regex, and Highlight registry naming

The plugin SHALL recognise exactly six quote pairs — ASCII straight, curly, guillemet, corner, corner-half, and book — each mapped to a CSS class suffix and its own `CSS.highlights` registry named `dialogue-quote-<suffix>`. For the symmetric ASCII straight pair the regex SHALL use first-quote-is-opener (`/"([^"\n]+?)"/g`); asymmetric pairs SHALL use `/<open>([^<close>\n]+?)<close>/g`. Body length MUST be ≥1, so empty pairs yield no range.

#### Scenario: Quote pair table is exact
- **WHEN** the plugin scans chapter text
- **THEN** the recognised pairs SHALL be exactly: `"` (U+0022, ASCII straight) / `"` (U+0022) → suffix `straight`, registry `dialogue-quote-straight`; `"` (U+201C) / `"` (U+201D) → `curly`, `dialogue-quote-curly`; `«` (U+00AB) / `»` (U+00BB) → `guillemet`, `dialogue-quote-guillemet`; `「` (U+300C) / `」` (U+300D) → `corner`, `dialogue-quote-corner`; `｢` (U+FF62) / `｣` (U+FF63) → `corner-half`, `dialogue-quote-corner-half`; `《` (U+300A) / `》` (U+300B) → `book`, `dialogue-quote-book`
- **AND** the authoritative table SHALL be:

| Opener | Closer | Suffix | Registry name |
|--------|--------|--------|---------------|
| `"` (U+0022, ASCII straight) | `"` (U+0022) | `straight` | `dialogue-quote-straight` |
| `"` (U+201C) | `"` (U+201D) | `curly` | `dialogue-quote-curly` |
| `«` (U+00AB) | `»` (U+00BB) | `guillemet` | `dialogue-quote-guillemet` |
| `「` (U+300C) | `」` (U+300D) | `corner` | `dialogue-quote-corner` |
| `｢` (U+FF62) | `｣` (U+FF63) | `corner-half` | `dialogue-quote-corner-half` |
| `《` (U+300A) | `》` (U+300B) | `book` | `dialogue-quote-book` |

#### Scenario: Each supported pair produces a range under its registry name
- **WHEN** an `html` chapter container's text contains every supported pair, e.g. `"a" "b" «c» 「d」 ｢e｣ 《f》` separated by spaces
- **THEN** each pair SHALL contribute one `Range` to the corresponding registry (`dialogue-quote-straight` … `dialogue-quote-book`); after the handler returns, each named `Highlight` SHALL contain the expected number of ranges

#### Scenario: Lone low quote produces no range
- **WHEN** the chapter contains `„unfinished` (U+201E, no closer)
- **THEN** no `Highlight` SHALL receive a range for that text and the original `„` SHALL render normally; `『…』` and any other Unicode quote not listed in the pair table SHALL likewise not be highlighted (deferred to a future change)

#### Scenario: Empty pair body produces no range
- **WHEN** the chapter contains `「」` or `""` with no characters between opener and closer
- **THEN** no `Highlight` SHALL receive a range for that empty pair

### Requirement: Match resolution

The handler SHALL resolve overlapping candidate matches deterministically using leftmost-longest single-pass scanning: for each text node visited via the TreeWalker, collect every candidate match across all six pairs, sort by start index ascending and by length descending on ties, then sweep left-to-right keeping each match whose start is ≥ the previous kept match's end and discarding any that overlap.

#### Scenario: Two non-overlapping ASCII pairs both yield ranges
- **WHEN** a text node contains `"foo" bar "baz"`
- **THEN** the `dialogue-quote-straight` Highlight SHALL receive two ranges, one covering `"foo"` and one covering `"baz"`

#### Scenario: Nested pair of supported types yields outer-only range
- **WHEN** a text node contains `「outer "inner" outer」` (inner ASCII straight pair fully contained inside outer corner pair)
- **THEN** exactly one range SHALL be added to `dialogue-quote-corner` covering the entire `「outer "inner" outer」` run; the inner ASCII pair SHALL NOT produce its own range because its match overlaps the outer match

### Requirement: TreeWalker traversal and ancestor exclusion

The handler SHALL walk text nodes inside the dispatch context's `container` element via `document.createTreeWalker(container, NodeFilter.SHOW_TEXT, …)`. The TreeWalker filter SHALL skip text nodes whose ancestor chain (between the text node and the container, exclusive of the container itself) includes any of `<code>`, `<pre>`, `<kbd>`, or `<samp>`. The handler SHALL NOT use a regex over the container's `innerHTML` or any equivalent string-based scan that could inspect attribute values.

#### Scenario: Quote characters inside attribute values do not produce ranges
- **WHEN** the chapter container includes `<a href="?q=「foo」" title="say 「bar」">「baz」</a>`
- **THEN** the `dialogue-quote-corner` Highlight SHALL contain exactly one range covering the visible text `「baz」`; no range SHALL cover any portion of the `href` or `title` attribute strings

#### Scenario: Quote run that spans an element boundary does not yield a range
- **WHEN** the chapter container includes `「foo<br>bar」` (opener and closer in different text nodes)
- **THEN** no range SHALL be added to any Highlight for that pair (neither the opener-side text node nor the closer-side text node contains both opener and closer)

#### Scenario: Code blocks are excluded
- **WHEN** the chapter container includes `<p>外面「對話」</p><pre><code>"code with quotes"</code></pre>`
- **THEN** the visible text `「對話」` outside the code block SHALL contribute one range to `dialogue-quote-corner`; no range SHALL be added for the ASCII quotes inside the `<code>` element

### Requirement: Highlight registry lifecycle

The plugin SHALL keep six module-scoped `Highlight` instances (one per suffix), created lazily on first dispatch and registered exactly once via `CSS.highlights.set(name, highlight)`. It SHALL track per-container ranges in a `WeakMap<HTMLElement, Range[]>` keyed by `container`. On each `chapter:dom:ready` dispatch it SHALL delete previously stored ranges from their suffix's `Highlight`, compute fresh leftmost-longest ranges and add them, then replace the WeakMap entry with the fresh list.

#### Scenario: Re-render of same container clears stale ranges
- **WHEN** a chapter is rendered, then the user edits and cancels (causing a render-epoch bump and a fresh dispatch with a new container reference) — OR the user edits a chapter and re-saves it (causing the same container to receive new tokens)
- **THEN** ranges from the prior dispatch SHALL be removed from the relevant `Highlight` instances before new ranges are added; the plugin SHALL NOT accumulate stale ranges that could paint detached or moved DOM positions
- **AND** stored ranges SHALL be removed via `highlight.delete(range)` and fresh ranges added via `highlight.add(range)`

#### Scenario: Multiple chapter containers coexist
- **WHEN** the reader displays two chapters simultaneously (each with its own `ChapterContent` instance and its own dispatched `chapter:dom:ready`)
- **THEN** each container's ranges SHALL coexist in the same global `Highlight` instances; ranges from one container SHALL NOT be deleted when the other container is re-dispatched

### Requirement: CSS surface

`plugins/dialogue-colorize/styles.css` SHALL define `::highlight()` rules for every registry name listed in the pair table, applying `color: var(--dialogue-color, <theme-default>)`. The fallback colour SHALL pass WCAG AA contrast against the reader's main background. The CSS SHALL NOT use any `::highlight()` selector for unsupported pairs and SHALL NOT include element-tagged selectors that would assume a wrapper `<span>` exists.

#### Scenario: Default colour applies to all six registry names
- **WHEN** the plugin's CSS is loaded and any of the six registries has at least one range
- **THEN** the painted ranges SHALL receive a non-default text colour distinct from the surrounding paragraph colour

#### Scenario: Theme override via CSS custom property
- **WHEN** a downstream stylesheet sets `--dialogue-color: red` on `body` or any chapter ancestor element
- **THEN** painted ranges inside that element SHALL pick up the overridden colour without further CSS changes

### Requirement: Storage and wire-format invariance

Installing or uninstalling the plugin SHALL NOT change chapter `.md` file contents on disk, the prompt sent to the LLM, the JSON/Markdown/plain-text export output, or the chapter content streamed from the backend over WebSocket or SSE. The plugin's effect SHALL be confined to the painted highlights of the rendered chapter container in the reader UI.

#### Scenario: Disk content unchanged
- **WHEN** the user reads a chapter containing `「對話」`, then disables the plugin and reads it again
- **THEN** the underlying `.md` file SHALL contain `「對話」` byte-identical in both states

#### Scenario: Export output unchanged
- **WHEN** the user invokes story export (Markdown, JSON, or plain text) with the plugin enabled
- **THEN** the exported artefact SHALL contain the original quote characters with no `<span>` wrappers, no `<mark>` elements, and no other inserted markup

### Requirement: `dialogue-colorize` exposes three settings

`plugins/dialogue-colorize/plugin.json` SHALL declare a `settingsSchema` block exposing:

- `enabled` (boolean, default `true`) — universal toggle.
- `dialogueColor` (string, default `""`) — CSS color string. Empty string is the sentinel for "fall through to the theme's `--text-name`".
- `enabledQuoteStyles` (array of strings, default all six, items enum `"straight" | "curly" | "guillemet" | "corner" | "corner-half" | "book"`) — selects which quote pairs are highlighted.

#### Scenario: Manifest is valid JSON-Schema

- **WHEN** the engine loads the plugin
- **THEN** the `settingsSchema` block conforms to JSON-Schema draft 7
- **AND** the settings page renders three form controls (boolean toggle, color string, multi-select)

### Requirement: Color override is applied via dedicated stylesheet

The plugin SHALL append a `<style id="plugin-dialogue-color-override">` element to `<head>` after the theme's `#theme-highlight-override`, targeting the same six `::highlight()` selectors with `color` set to the validated `dialogueColor`. It SHALL validate the value with `CSS.supports("color", value)` before injecting; invalid or empty values SHALL remove the override stylesheet so the theme override applies. The rule MUST NOT use `!important`, since source-order precedence is sufficient.

#### Scenario: Valid color overrides theme

- **WHEN** `dialogueColor` is set to `"#aa5500"`
- **AND** `CSS.supports("color", "#aa5500")` returns `true`
- **THEN** the plugin injects the override stylesheet
- **AND** dialogue quote runs paint with `#aa5500`
- **AND** neither the injected rule nor the theme override uses `!important` outside the theme's single existing usage

#### Scenario: Invalid color falls back to theme

- **WHEN** `dialogueColor` is set to `"not-a-color"`
- **THEN** the plugin removes any existing override stylesheet
- **AND** dialogue quote runs paint with the theme's `--text-name`

### Requirement: Quote-style filtering honours the multi-select

When `enabledQuoteStyles` excludes a style, the plugin SHALL skip the corresponding pattern in its `PAIRS` iteration so those quote runs are not added to any `Highlight` instance.

#### Scenario: User unchecks straight-quote style

- **WHEN** `enabledQuoteStyles` is `["curly","guillemet","corner","corner-half","book"]`
- **THEN** straight `"..."` runs are NOT highlighted
- **AND** all five other styles continue to be highlighted
