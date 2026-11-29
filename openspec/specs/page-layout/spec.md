# Page Layout

## Purpose

Defines the overall page structure, grid layout, header/navigation sizing, colour theme variables, and text styling for the story reader interface.

## Requirements

### Requirement: Content area and sidebar responsive layout

The `ContentArea.vue` component SHALL render the chapter content and provide a sidebar region for plugin elements. Placement SHALL use the generic `.plugin-sidebar` class: a `watchPostEffect` queries matching elements inside the content wrapper and relocates them into the sidebar node via `appendChild`. Below 768px, CSS media queries SHALL make the sidebar `position: static` in a single-column grid flowing below the content.

#### Scenario: Plugin elements relocated to sidebar on desktop
- **WHEN** plugin-rendered HTML contains an element with the `.plugin-sidebar` class and the viewport is 768px or wider
- **THEN** `ContentArea.vue`'s `watchPostEffect` SHALL relocate the element to the sidebar DOM node

#### Scenario: Sidebar flows below content on mobile
- **WHEN** plugin-rendered HTML contains an element with the `.plugin-sidebar` class and the viewport is below 768px
- **THEN** the element SHALL still be relocated to the sidebar DOM node, but CSS media queries SHALL make the sidebar `position: static` with a single-column grid layout so it flows below the chapter content

#### Scenario: Generic class name used for relocation
- **WHEN** inspecting `ContentArea.vue` source for sidebar relocation logic
- **THEN** the querySelector SHALL use `.plugin-sidebar` — no plugin-specific class names SHALL be hardcoded
- **AND** the imperative relocation SHALL be justified because plugin HTML arrives as raw `v-html` strings, which `<Teleport>` cannot target
- **AND** no plugin-specific class names (such as `.status-float`) SHALL be hardcoded in the main project's component code

#### Scenario: Multiple plugins use sidebar placement
- **WHEN** two different plugins produce HTML elements with the `.plugin-sidebar` class
- **THEN** `ContentArea.vue` SHALL relocate both elements to the sidebar in document order

### Requirement: Plugin panel slot in the main layout

`MainLayout.vue` SHALL provide a `<div id="plugin-panel-slot">` element as a shared mount point for plugin floating panels, occupying a z-index tier of 100 between the content and sidebar layers (10–20) and the modal layers (1000+). The `plugin-panel-slot` capability specifies its full requirements.

#### Scenario: Plugin panel slot available alongside sidebar
- **WHEN** `MainLayout` is rendered
- **THEN** `#plugin-panel-slot` SHALL be present in the DOM as a sibling of the `<main>` content area
- **AND** plugins MAY use either `.plugin-sidebar` (for sidebar-docked panels) or `#plugin-panel-slot` (for floating panels) depending on their UI needs
- **AND** the container SHALL occupy a z-index tier (100) between the `content/sidebar` layers (10–20) and the modal layers (1000+)

### Requirement: Sidebar transient hide during LLM streaming

While `useChatApi().isLoading === true`, the `Sidebar.vue` host (`<aside class="sidebar">`) SHALL receive a hidden-during-stream CSS class (e.g. `.sidebar--hidden-during-stream`) on the existing element, which SHALL remain mounted. On desktop (≥768px) the class SHALL apply `visibility: hidden`, `opacity: 0`, and `pointer-events: none` with the layout box preserved so the chapter column does not shift; on mobile (<768px) it SHALL apply `display: none` so the empty vertical slot collapses.

#### Scenario: Sidebar hides while streaming on desktop

- **WHEN** the user submits a chat message on a viewport ≥ 768 px and `useChatApi().isLoading` becomes `true`
- **THEN** the `<aside class="sidebar">` element SHALL receive the hidden-during-stream class
- **AND** its computed `visibility` SHALL be `hidden` and `opacity` SHALL be `0`
- **AND** the chapter column's horizontal width SHALL NOT change

#### Scenario: Sidebar hides while streaming on mobile

- **WHEN** the user submits a chat message on a viewport < 768 px and `useChatApi().isLoading` becomes `true`
- **THEN** the `<aside class="sidebar">` element SHALL receive the hidden-during-stream class
- **AND** its computed `display` SHALL be `none` so the vertical slot collapses
- **AND** the chapter content immediately above SHALL NOT be visually pushed down by an empty gap

### Requirement: Sidebar hide restoration and persistence

The class SHALL be removed within the same render frame whenever `isLoading` returns to `false`, and the sidebar SHALL be visible again immediately. The hidden state SHALL derive purely from the in-memory `useChatApi().isLoading` ref and SHALL NOT persist any flag to `localStorage`, `sessionStorage`, IndexedDB, cookies, the URL query string, or any other store; after a full page reload the sidebar SHALL start visible.

#### Scenario: Sidebar reappears on stream completion

- **WHEN** an LLM stream completes successfully and `isLoading` flips to `false`
- **THEN** the hidden-during-stream class SHALL be removed from `<aside>` within the same render frame
- **AND** the sidebar SHALL be visible (`visibility: visible` on desktop, normal `display` on mobile)
- **AND** no animation or debounce delay SHALL be introduced

#### Scenario: Sidebar reappears on stream abort

- **WHEN** the user clicks the abort/cancel control during streaming and `isLoading` flips to `false` (this typically happens when the server acknowledges the abort, not necessarily on the client click itself)
- **THEN** the hidden-during-stream class SHALL be removed
- **AND** the sidebar SHALL be visible immediately upon the `isLoading → false` transition

#### Scenario: Sidebar reappears on stream error

- **WHEN** the streaming request errors out (network failure, server 5xx, decode error) and `isLoading` flips to `false`
- **THEN** the hidden-during-stream class SHALL be removed
- **AND** the sidebar SHALL be visible immediately

#### Scenario: DOM stays mounted across hide/show cycles

- **WHEN** `isLoading` toggles from `false` → `true` → `false` while plugin `.plugin-sidebar` panels are present in `<aside>`
- **THEN** those `.plugin-sidebar` elements SHALL retain their identity (same DOM nodes, same event listeners, same internal state)
- **AND** `ContentArea.vue`'s relocation `watchPostEffect` SHALL NOT need to re-run as a result of the toggle

#### Scenario: Sidebar starts visible on fresh page load

- **WHEN** the user reloads the page (or otherwise causes the JS bundle to be freshly evaluated) and no chat activity has occurred yet
- **THEN** `<aside class="sidebar">` SHALL NOT carry the hidden-during-stream class
- **AND** the sidebar SHALL be fully visible

#### Scenario: Hidden state is not persisted

- **WHEN** the sidebar is in the hidden-during-stream state and the user reloads the page
- **THEN** after reload, `<aside class="sidebar">` SHALL be visible (no hidden class)
- **AND** no key matching the hidden-state name SHALL be present in `localStorage`, `sessionStorage`, IndexedDB, cookies, or the URL query string

### Requirement: Sidebar suppression scope and assumptions

The hide rule SHALL only suppress the `<aside class="sidebar">` element, leaving the streaming preview area, chapter content, header, chat input, and other UI unaffected; the sidebar's children inherit the suppression transitively. The requirement assumes a single-flight LLM request model; if concurrent requests are introduced, `isLoading`'s boolean semantics SHALL be revisited (e.g. refcounting).

#### Scenario: Other UI surfaces unaffected

- **WHEN** `isLoading === true` and the sidebar is hidden
- **THEN** the streaming preview area inside `ChatInput.vue` SHALL still render visibly
- **AND** the header, chapter content, and chat input controls SHALL be unaffected by the hide rule
- **AND** on desktop (≥ 768 px) the page body's scroll position SHALL NOT change as a result of the toggle (the layout box is preserved). On mobile (< 768 px) the page MAY shorten because the sidebar's vertical slot collapses; in that case the browser's native scroll-anchoring behaviour SHALL be relied upon.

### Requirement: Sidebar hide containment

The suppression SHALL be a visual-only mitigation: the `ContentArea.vue` relocation `watchPostEffect` MAY still re-run and mutate the `<aside>` subtree, and deferring or batching that work is out of scope. Plugin polling timers, fetches, and event listeners SHALL continue running unaffected while the sidebar is hidden.

#### Scenario: Plugin polling continues while sidebar is hidden

- **WHEN** `isLoading === true` and the sidebar is hidden, and a plugin (e.g., `sd-webui-image-gen`) has an active polling timer for image metadata
- **THEN** the polling timer SHALL continue firing on schedule
- **AND** any fetch the timer triggers SHALL proceed normally
- **AND** when the sidebar reappears at stream end, it SHALL display the most recently polled state

#### Scenario: Hidden sidebar does not capture clicks

- **WHEN** `isLoading === true` and the user clicks at a screen position that would normally hit the sidebar (e.g., on a pre-stream visible thumbnail)
- **THEN** the click event SHALL NOT be received by the sidebar or its children (`pointer-events: none` on desktop; the element does not exist in the layout on mobile)
- **AND** the click SHALL fall through to whichever element is now at that position (or be a no-op over the backdrop)

### Requirement: Compact header sizing

The sticky `<header>` SHALL use reduced vertical and horizontal padding and compact button padding to minimise its height. When a story is loaded it SHALL contain the story selector toggle, folder-name display, reload button, tools-menu button, settings button, and the chapter-navigation cluster in this left-to-right order: first-chapter jump (`⇇`), previous chapter (`← 上一章`), progress indicator (`i / N`), next chapter (`下一章 →`), last-chapter jump (`⇉`).

#### Scenario: Compact header padding

- **WHEN** the application is rendered
- **THEN** the header SHALL use `py-1 px-3` padding and buttons SHALL use `px-2 py-1` padding for a minimal-height header bar

#### Scenario: Header layout when story is loaded

- **WHEN** a story is loaded (chapters are present) on a viewport ≥ 768 px
- **THEN** the header SHALL display the story selector toggle, folder name, reload button, tools-menu button, settings button, and the chapter-navigation cluster (`⇇` `← 上一章` `i / N` `下一章 →` `⇉`) in a single unified bar
- **AND** the progress indicator SHALL read `3 / 11` when chapter 3 of an 11-chapter story is open

### Requirement: Mobile header single-row layout

At 767px or less the header SHALL adapt to a single-row layout via CSS media queries: the `.folder-name` breadcrumb SHALL be hidden; `⇇` and `⇉` SHALL be hidden from view, focus, and assistive tech; `← 上一章`, the progress indicator, and `下一章 →` SHALL remain visible; the `📖`, `🔄`, `🧰`, and `⚙️` buttons SHALL remain visible.

#### Scenario: Mobile header layout when story is loaded

- **WHEN** a story is loaded (chapters are present) on a viewport in the audited mobile range (360 px to 767 px) at default user-agent text scaling
- **THEN** the header SHALL display only the story selector toggle (`📖`), the reload button (`🔄`), the tools-menu button (`🧰`), the settings button (`⚙️`), and the reduced chapter-navigation cluster (the previous button, the `i / N` progress indicator, and the next button) in a single row without wrapping or horizontal overflow, and the folder-name breadcrumb, the `⇇` button, and the `⇉` button SHALL NOT be visible or focusable
- **AND** series and story name SHALL remain reachable through the `📖` story-selector dropdown
- **AND** the hidden `.folder-name` breadcrumb SHALL be of the form `<series> / <story>`
- **AND** the no-overflow guarantee SHALL hold at default user-agent text scaling for widths 360px to 767px; widths below 360px or non-default text scaling are not guaranteed, and a future regression there SHALL extend coverage rather than re-introduce wrap
- **AND** under non-default text scaling (e.g. browser-level zoom or a user-set base font size of `200 %` or more) the guarantee is not claimed

### Requirement: Narrow-viewport chapter control labels

Below 410px the `← 上一章` and `下一章 →` labels SHALL collapse to icon-only `←` and `→`: the Chinese label span SHALL be `display: none` while the button keeps an `aria-label` with the full localized name and remains a single tap target. `.chapter-progress` SHALL be constrained with `flex-shrink: 1`, `min-width: 0`, and truncation styles so long counters do not push other items off-screen.

#### Scenario: Narrow-viewport label collapse on prev/next chapter buttons

- **WHEN** a story is loaded on a viewport whose width is below 410 px (audited at 360 px and 375 px) at default user-agent text scaling
- **THEN** the previous-chapter button SHALL display as `←` only (with the "上一章" text label hidden), the next-chapter button SHALL display as `→` only (with the "下一章" text label hidden), both buttons SHALL still expose their full localized label via `aria-label`, the document SHALL satisfy `documentElement.scrollWidth === clientWidth` (no horizontal page overflow), and the header row SHALL still NOT wrap

#### Scenario: Wider mobile viewport keeps the full text labels

- **WHEN** a story is loaded on a viewport whose width is between 410 px and 767 px (audited at 443 px)
- **THEN** the previous-chapter button SHALL display as `← 上一章` (with the text label visible), the next-chapter button SHALL display as `下一章 →` (with the text label visible), and the document SHALL satisfy `documentElement.scrollWidth === clientWidth`

#### Scenario: Long chapter counter does not overflow

- **WHEN** a story with 999 chapters is loaded at chapter 123 (so the progress indicator reads `123 / 999`) on a 360 px viewport at default text scaling
- **THEN** the document SHALL satisfy `documentElement.scrollWidth === clientWidth` (no horizontal overflow), the header row SHALL NOT wrap, and the `.chapter-progress` element computed style SHALL include `overflow: hidden`, `text-overflow: ellipsis`, and `white-space: nowrap` so any further-overrun counter truncates rather than pushing other items off-screen
- **AND** the guarantee SHALL hold for any plausible counter string up to and including `999 / 999`

### Requirement: Header collapse is CSS-only and shares breakpoints

The label collapse and the mobile-to-desktop restoration SHALL NOT remount the buttons or `AppHeader`: both SHALL be pure CSS media-query toggles so Vue state (focus inside the cluster, tooltip or dropdown open state) is preserved. The mobile breakpoint (`@media (max-width: 767px)`) SHALL equal `ContentArea.vue`'s grid-collapse rule so header and content collapse together; `@media (max-width: 409px)` is a separate narrower threshold inside the mobile range.

#### Scenario: Label collapse is CSS-only (no remount)

- **WHEN** the viewport is resized from 443 px to 375 px and back, with the previous-chapter button focused
- **THEN** the prev/next button DOM elements SHALL NOT be remounted, focus SHALL remain on the previous-chapter button across the transitions, and the button's `aria-label` SHALL remain stable throughout

#### Scenario: Mobile breakpoint matches content-area breakpoint

- **WHEN** inspecting the header's mobile-collapse media query and `ContentArea.vue`'s grid-collapse media query
- **THEN** both SHALL use `@media (max-width: 767px)` (identical breakpoint), so resizing past 768 px collapses or restores both elements simultaneously

#### Scenario: Resize from mobile to desktop restores hidden controls without remount

- **WHEN** the viewport is resized from 443 px (or any mobile width) to 1280 px (or any desktop width) within the same page session
- **THEN** the breadcrumb, the `⇇` button, and the `⇉` button SHALL become visible again, and the transition SHALL NOT require remounting the `AppHeader` component (i.e. component-local state such as the StorySelector's open / closed state SHALL be preserved across the transition)

### Requirement: Chapter navigation cluster visibility

The chapter-navigation cluster SHALL be hidden via `v-if` until a story is loaded, leaving only the story selector, reload button, tools-menu button, and settings button visible.

#### Scenario: Navigation cluster hidden before story load

- **WHEN** no story has been loaded yet
- **THEN** the entire chapter-navigation cluster — first-chapter button, previous button, progress indicator, next button, last-chapter button — SHALL be hidden via Vue directive (`v-if`), and only the story selector, reload button, tools-menu button, and settings button SHALL remain visible

### Requirement: Tools menu placement and hamburger ownership

The `🧰` tools-menu button SHALL sit adjacent to the `⚙️` settings button and share the same `header-btn header-btn--icon` class set; clicking it SHALL toggle a dropdown rendered as a `<header>` descendant (NOT via `<Teleport>`) so it inherits the header's sticky stacking context and z-index. `AppHeader.vue` SHALL NOT declare a hamburger button or `mobileMenuOpen` ref; any `☰` SHALL come from a layout-owned `#leading` slot fill governed by the `settings-page`/`tools-menu` capabilities.

#### Scenario: No hamburger button declared by AppHeader itself

- **WHEN** the application is rendered in any state, at any viewport width
- **THEN** `AppHeader.vue` SHALL NOT declare a `☰` hamburger button in its own template and SHALL NOT declare an unused `mobileMenuOpen` reactive state ref; any `☰` that appears within the `<header>` element SHALL originate from a layout-owned `#leading` slot fill (e.g. `SettingsLayout` or `ToolsLayout`) and SHALL be governed by the `settings-page` or `tools-menu` capability, not by this requirement

#### Scenario: Tools button placement

- **WHEN** the application is rendered with a loaded story on a desktop viewport
- **THEN** the `🧰` tools-menu button SHALL appear in the header immediately adjacent to the `⚙️` settings button (no other interactive control between them)

#### Scenario: Tools dropdown is a descendant of header

- **WHEN** the user opens the tools dropdown by clicking `🧰`
- **THEN** the rendered dropdown panel SHALL be a descendant element of the `<header>` element, NOT a direct child of `<body>` (no `<Teleport>` is used)

### Requirement: Prompt-editor toolbar narrow-viewport wrap

The prompt-editor settings page (`/settings/prompt-editor`) SHALL render its toolbar action cluster (`＋ 新增訊息`, `↻ 回復預設`, `儲存`, `預覽 Prompt`) so that narrower container widths wrap it onto multiple rows aligned to the trailing edge instead of overflowing. The `.toolbar-actions` flex container SHALL declare `flex-wrap: wrap`, SHALL NOT pin its width via `flex-shrink: 0`, and SHALL right-align via `justify-content: flex-end` so `預覽 Prompt` lands flush with the trailing edge.

#### Scenario: Toolbar action cluster wraps without overflow at narrow viewport

- **WHEN** the prompt-editor page is rendered in a viewport whose width is narrower than the action cluster's natural one-line width (audited at 360 px and 375 px)
- **THEN** the action cluster SHALL wrap onto two or more rows within the editor pane, every button SHALL remain fully inside the viewport (`getBoundingClientRect().right ≤ window.innerWidth`), and the document SHALL NOT introduce horizontal page overflow (`document.body.scrollWidth === window.innerWidth`)

#### Scenario: Toolbar action cluster fits on one row on wider viewports

- **WHEN** the prompt-editor page is rendered in a viewport whose width is at least the action cluster's natural one-line width (audited at 390 px, 443 px, and 1280 px)
- **THEN** the action cluster SHALL render on a single row right-aligned within the toolbar with no wrap

### Requirement: Colour variable merge for love theme

The CSS custom properties SHALL be defined in the shared theme file with the following colour values for the love theme:
- `--text-main` SHALL be `rgba(207, 207, 197, 1)`
- `--text-italic` SHALL be `rgba(145, 145, 145, 1)`
- `--text-underline` SHALL be `rgba(145, 145, 145, 1)`
- `--text-quote` SHALL be `rgba(198, 193, 151, 1)`
- `--shadow-color` SHALL be `rgba(0, 0, 0, 0.9)`
- `--shadow-width` SHALL be `2px`
- `--border-outer` SHALL be `rgba(0, 0, 0, 1)`

#### Scenario: Updated main text colour is applied
- **WHEN** the page is rendered with the love theme
- **THEN** the `--text-main` CSS custom property SHALL resolve to `rgba(207, 207, 197, 1)`

#### Scenario: Theme variables defined in shared file not inline
- **WHEN** the theme variables are inspected
- **THEN** all `--text-*`, `--shadow-*`, `--border-*`, and `--font-*` custom properties SHALL be defined in the shared theme CSS file, not in inline `<style>` blocks or component-scoped styles

### Requirement: Custom font stacks

The shared theme file SHALL define two CSS custom properties for font families: `--font-system-ui`, a CJK-optimised sans-serif stack, and `--font-antique`, an antique/serif stack featuring the Iansui web font. The Iansui font and Noto Sans families SHALL be loaded via Google Fonts `<link rel="stylesheet">` in the `index.html` `<head>`, preceded by `<link rel="preconnect">` hints for `fonts.googleapis.com` and `fonts.gstatic.com`.

#### Scenario: Font stacks use the documented families

- **WHEN** the `--font-system-ui` custom property is inspected
- **THEN** its value SHALL be `Noto Sans TC, Noto Sans JP, Noto Sans SC, Noto Sans, Noto Color Emoji, Microsoft JhengHei, Heiti TC, system-ui, sans-serif`
- **AND** `--font-antique` SHALL be `Iansui, Superclarendon, "Bookman Old Style", "URW Bookman", "URW Bookman L", "Georgia Pro", Georgia, serif`

#### Scenario: Body text uses system-ui font stack
- **WHEN** the page is rendered
- **THEN** the `body` element's `font-family` SHALL resolve to the `--font-system-ui` custom property value

#### Scenario: Font definitions in theme file
- **WHEN** the `--font-system-ui` and `--font-antique` custom properties are inspected
- **THEN** they SHALL be defined in the shared theme CSS file alongside other theme variables

### Requirement: Content area padding
The `#content` element SHALL have horizontal padding so that prose text has breathing room within the grid column and does not sit flush against the container edges.

#### Scenario: Content has horizontal padding
- **WHEN** the story content is rendered inside `#content`
- **THEN** the content area SHALL have horizontal padding applied (e.g., `padding: 0 1rem`)

### Requirement: Body background colour preserved
The `body` element's `background-color` SHALL remain `#0f0a0c` (original love theme) as a fallback. When a background image is configured (via the `frontend-background` capability), the background colour SHALL serve as the fallback beneath the image and overlay layers. The colour merge only affects text and tint variables, not the page background base colour.

#### Scenario: Body background unchanged
- **WHEN** the page is rendered
- **THEN** the body background-color SHALL be `#0f0a0c`

#### Scenario: Background colour visible as fallback under image
- **WHEN** the page is rendered with a configured background image that fails to load
- **THEN** the `#0f0a0c` background colour SHALL remain visible as the fallback

### Requirement: Prose text-shadow
Paragraph text in the prose content area SHALL have a `text-shadow` using `--shadow-width` and `--shadow-color` to improve legibility against the background.

#### Scenario: Prose paragraphs have text-shadow
- **WHEN** paragraph text is rendered inside `#content`
- **THEN** the paragraphs SHALL have `text-shadow: var(--shadow-width) var(--shadow-width) 4px var(--shadow-color)` applied

### Requirement: Option button styling
Each option button SHALL be visually styled as a clickable button with clear borders, padding, and readable text. The option number SHALL be displayed alongside or within the button. The buttons SHALL have hover and active visual states defined entirely in CSS using `:hover` and `:active` pseudo-classes. No inline `onmouseover` or `onmouseout` event handlers SHALL be used.

#### Scenario: Buttons have interactive states via CSS
- **WHEN** the user hovers over an option button
- **THEN** the button SHALL visually indicate it is interactive (e.g., change background color or border) using CSS `:hover` rules, not inline JavaScript event handlers

#### Scenario: No inline hover handlers in HTML
- **WHEN** the page HTML is rendered
- **THEN** no elements SHALL contain `onmouseover` or `onmouseout` attributes

### Requirement: No global bridge functions

The page layout and application wiring SHALL NOT register global functions on the `window` object for inter-module communication (e.g., `window.__appendToInput`). Module communication SHALL use Vue's component event system (`emit`/`props`), `provide`/`inject`, or composable shared state instead of direct ES module imports of DOM-manipulating functions. This eliminates global namespace pollution and enables strict CSP.

#### Scenario: window.__appendToInput is removed
- **WHEN** the application initializes
- **THEN** `window.__appendToInput` SHALL NOT be defined on the global `window` object

#### Scenario: Options panel communicates via Vue events
- **WHEN** the options panel needs to append text to the chat input
- **THEN** it SHALL emit a Vue event or use a shared composable to communicate with the chat input component instead of calling a global bridge function or directly importing a DOM-manipulating module function

### Requirement: CSS hover states for interactive elements

All interactive elements (option buttons, navigation controls, folder picker) SHALL define their hover, focus, and active visual states using CSS pseudo-classes (`:hover`, `:focus`, `:active`) in component-scoped `<style scoped>` blocks or the shared theme file. No inline event handlers (`onmouseover`, `onmouseout`, `onfocus`, `onblur`) SHALL be used for visual state changes anywhere in the page.

#### Scenario: All hover effects use CSS
- **WHEN** the page is rendered with interactive elements
- **THEN** all hover visual effects SHALL be defined in component-scoped `<style scoped>` blocks or shared CSS using pseudo-classes, and no inline event handler attributes for visual state changes SHALL exist in the HTML

#### Scenario: CSP compatibility
- **WHEN** a strict Content Security Policy is active that blocks inline scripts
- **THEN** all interactive visual states SHALL continue to function because they are CSS-based, not JavaScript-based

### Requirement: CSS architecture decomposition

The ~700 lines of inline CSS embedded in `index.html` `<style>` blocks SHALL be decomposed into three layers: a shared theme variables file holding all custom properties (`--text-main`, `--text-italic`, `--font-system-ui`, etc.) and love-theme base colours, a shared base/reset stylesheet for typography, body background, font-face loading, and resets, and layout-specific styles in Vue SFC `<style scoped>` blocks.

#### Scenario: Theme variables in shared file
- **WHEN** the application is built
- **THEN** a shared theme CSS file SHALL define all CSS custom properties (`--text-main`, `--text-italic`, `--text-underline`, `--text-quote`, `--shadow-color`, `--shadow-width`, `--border-outer`, `--font-system-ui`, `--font-antique`, `--settings-sidebar-width`, `--settings-sidebar-bg`, `--settings-sidebar-active-bg`, `--settings-sidebar-active-border`, `--settings-content-padding`) and the values SHALL match the existing love theme values exactly for reader variables, with new settings variables using theme-consistent colours
- **AND** that shared theme file SHALL be `theme.css`

### Requirement: Minimal index.html and SFC-scoped styles

`index.html` SHALL be reduced to a minimal Vue mount point with no inline `<style>` blocks containing layout or theme rules, and layout-specific styles SHALL live in `<style scoped>` blocks within the Vue SFCs that need them. All visual appearance SHALL be preserved identically after decomposition.

#### Scenario: No inline styles in index.html
- **WHEN** the `index.html` file is inspected
- **THEN** it SHALL contain no `<style>` blocks with layout, theme, or component styling — only a Vue mount point (`<div id="app">`) and necessary `<link>`/`<script>` tags for the Vite bundle

#### Scenario: Component-scoped styles in SFCs
- **WHEN** a Vue SFC (e.g., `AppHeader.vue`, `Sidebar.vue`, `SettingsLayout.vue`) defines layout styles
- **THEN** those styles SHALL be in a `<style scoped>` block within the SFC, not in a global stylesheet

### Requirement: Settings layout styling via custom properties

The theme file SHALL also define the settings custom properties `--settings-sidebar-width` (approximately `200px`), `--settings-sidebar-bg`, `--settings-sidebar-active-bg`, `--settings-sidebar-active-border`, and `--settings-content-padding`. `SettingsLayout.vue` SHALL define its layout styles in a `<style scoped>` block with the sidebar at `var(--settings-sidebar-width)` and the content filling the remaining space, marking the active tab with a left-border accent plus highlighted background.

#### Scenario: Settings layout uses CSS custom properties
- **WHEN** the `SettingsLayout.vue` component is rendered
- **THEN** the sidebar width SHALL reference `var(--settings-sidebar-width)`, the active tab SHALL use `var(--settings-sidebar-active-bg)` and `var(--settings-sidebar-active-border)`, and the content area padding SHALL use `var(--settings-content-padding)`

#### Scenario: Settings sidebar active tab indicator
- **WHEN** a settings tab is active (matched by Vue Router)
- **THEN** the active tab's `<router-link>` SHALL have a left-border accent and background highlight applied via the `active-class` CSS rules, using the settings CSS custom properties

### Requirement: No body-level scroll on settings and tools routes at desktop widths

On `/settings`, `/settings/*`, `/tools`, and `/tools/*` routes at viewports ≥ 768 px, the document body SHALL NOT introduce a vertical scrollbar; tall content SHALL scroll only within the layout's drawer and content scroll containers defined by the `settings-page` and `tools-menu` capabilities. The sticky `<header>` SHALL remain pinned to viewport `y = 0`. Other routes, notably reading routes (`/`, `/<series>`, `/<series>/<story>/chapter/<i>`), SHALL continue to use body-level scrolling.

#### Scenario: Reading routes still scroll the body

- **WHEN** the user is on a reading route (e.g. `/test/test/chapter/1`) at any viewport width
- **THEN** the document body MAY produce a vertical scrollbar as it does today; this requirement SHALL NOT restrict reading-route scroll behavior

#### Scenario: Body has no vertical scrollbar on settings desktop

- **WHEN** the user navigates to any `/settings/*` route at a viewport ≥ 768 px
- **THEN** `document.documentElement.scrollHeight` SHALL be less than or equal to `document.documentElement.clientHeight + 1` and `<header>`'s top edge SHALL remain pinned to viewport `y = 0`

#### Scenario: Body has no vertical scrollbar on tools desktop

- **WHEN** the user navigates to any `/tools/*` route at a viewport ≥ 768 px
- **THEN** `document.documentElement.scrollHeight` SHALL be less than or equal to `document.documentElement.clientHeight + 1` and `<header>`'s top edge SHALL remain pinned to viewport `y = 0`

### Requirement: Reading area vertical spacing rhythm

The reading area's per-chapter action toolbar and host sidebar SHALL follow a consistent vertical spacing rhythm so the chapter column reads as discrete units and the sidebar aligns with it. The `.chapter-toolbar` rendered by `reader-src/src/components/ChapterContent.vue` SHALL declare `margin-top: 1rem` in addition to its existing `margin-bottom: 1rem`, uniformly for every toolbar instance including the first chapter's (no `:not(:first-child)` or sibling-combinator scoping).

#### Scenario: Chapter toolbar has 1rem top margin on first chapter

- **WHEN** the reader renders the chapter list and the first `ChapterContent.vue` instance is mounted
- **THEN** its `.chapter-toolbar` element's computed `margin-top` SHALL be `1rem` (16px at the default root font-size)
- **AND** the rule SHALL apply equally regardless of whether the toolbar is the first child of its parent

#### Scenario: Chapter toolbar has 1rem top margin on subsequent chapters

- **WHEN** the reader renders chapter N where N > 1
- **THEN** chapter N's `.chapter-toolbar` element's computed `margin-top` SHALL be `1rem`
- **AND** standard CSS margin collapsing with the preceding sibling's `margin-bottom` MAY occur — this is the intended uniform rhythm and SHALL NOT be worked around

#### Scenario: Desktop sidebar declares no overflow-y scroll container

- **WHEN** inspecting the default desktop `.sidebar` declaration block in `reader-src/src/components/Sidebar.vue`
- **THEN** it SHALL NOT declare `overflow-y`, `scrollbar-width`, or a `::webkit-scrollbar` rule, because without a height cap those declarations are dead code
- **AND** `overflow-y: auto/scroll/hidden` SHALL be understood to establish a new scroll container and Block Formatting Context that would silently prevent any descendant `position: sticky` element from sticking relative to the viewport
- **AND** if a future layout restores a height constraint and needs scroll behaviour, the `overflow-y` and scrollbar rules SHALL be added back at that time alongside the constraint

### Requirement: Sidebar non-pinning sticky position

The `.sidebar` rendered by `reader-src/src/components/Sidebar.vue` SHALL retain `position: sticky` but SHALL NOT declare `top`, `right`, `bottom`, or `left` in its default desktop state, so it scrolls with the chapter column instead of pinning to the viewport. It SHALL NOT declare `max-height: calc(100vh - var(--header-height) - 16px)` or any equivalent viewport-relative cap, so tall relocated `.plugin-sidebar` panels SHALL increase document height and scroll with the page.

#### Scenario: Sidebar declares position sticky without top offset

- **WHEN** inspecting the `.sidebar` selector in `reader-src/src/components/Sidebar.vue`'s `<style scoped>` block
- **THEN** `position: sticky` SHALL be present
- **AND** `top`, `right`, `bottom`, and `left` SHALL all be absent from the selector's declaration block

#### Scenario: Sidebar has no desktop max-height cap

- **WHEN** inspecting the default `.sidebar` selector in `reader-src/src/components/Sidebar.vue`'s `<style scoped>` block
- **THEN** `max-height: calc(100vh - var(--header-height) - 16px)` SHALL be absent
- **AND** no other viewport-relative `max-height` declaration SHALL replace it in that default selector

#### Scenario: Sidebar scrolls with content on desktop

- **WHEN** a desktop user (viewport ≥ 768px) scrolls a long chapter with relocated sidebar panels
- **THEN** the `<aside class="sidebar">` element SHALL scroll with the chapter content rather than pinning at a fixed viewport offset
- **AND** tall sidebar content SHALL increase the page's scrollable document height instead of being clipped by a host-sidebar max-height cap
- **AND** the chapter column SHALL not shift horizontally as a result of any sidebar layout change

### Requirement: Sidebar desktop scroll properties

The `.sidebar` default desktop state SHALL NOT declare `overflow-y`, `scrollbar-width`, or a `::webkit-scrollbar` rule: without a height cap these are dead code. A plugin needing a bounded internal scroll region SHALL define that bound inside its own panel rather than relying on the host `<aside>`. If a future layout restores a height constraint, those rules SHALL return with it.

#### Scenario: Plugin-owned scroll regions remain possible

- **WHEN** a relocated `.plugin-sidebar` panel defines its own internal scroll container
- **THEN** that plugin-owned scroll container MAY scroll independently inside the panel
- **AND** the host `<aside class="sidebar">` SHALL NOT be the component imposing the removed viewport-relative height cap

### Requirement: Sidebar mobile override preserved

`reader-src/src/components/Sidebar.vue` SHALL retain its `<style scoped>` `@media (max-width: 767px)` override setting `.sidebar { position: static; max-height: none; overflow-y: visible; }` and `.sidebar.sidebar--hidden-during-stream { display: none; }`, with the non-pinning and no-cap rules applying only to the default desktop state.

#### Scenario: Mobile layout unchanged

- **WHEN** a mobile user (viewport < 768px) loads the reader
- **THEN** the sidebar SHALL still render `position: static` with `max-height: none` and `overflow-y: visible` per the existing `<style scoped>` `@media (max-width: 767px)` block in `Sidebar.vue`
- **AND** the chapter toolbar's `margin-top: 1rem` SHALL still apply (mobile inherits the desktop spacing rule)

### Requirement: Legacy sidebar CSS removal

`reader-src/src/styles/base.css` SHALL no longer contain the inert `#sidebar`, `#sidebar::-webkit-scrollbar`, `#sidebar:empty`, `.content-wrapper:has(#sidebar:empty)`, or `@media (max-width: 767px) { #sidebar { … } }` rule blocks. No element carries `id="sidebar"`, and these blocks replicate the 42px sticky offset already removed from the live `.sidebar` selector. The `.content-wrapper` rule and its mobile `grid-template-columns: 1fr` declaration SHALL remain intact.

#### Scenario: Dead `#sidebar` rules removed from base.css

- **WHEN** inspecting `reader-src/src/styles/base.css`
- **THEN** no `#sidebar` selector SHALL appear in the file (no `#sidebar { … }`, `#sidebar::-webkit-scrollbar`, `#sidebar:empty`, `.content-wrapper:has(#sidebar:empty)`, or `@media … { #sidebar { … } }` rule blocks)
- **AND** the `.content-wrapper` rule and the mobile `@media (max-width: 767px) { .content-wrapper { grid-template-columns: 1fr; } }` declaration SHALL remain
- **AND** the removal SHALL prevent silent re-pinning at higher specificity should an `id="sidebar"` ever be added

#### Scenario: Desktop sidebar has no overflow-y or scrollbar rules

- **WHEN** inspecting the default `.sidebar` selector in `reader-src/src/components/Sidebar.vue`'s `<style scoped>` block
- **THEN** `overflow-y` SHALL be absent from the declaration block
- **AND** `scrollbar-width` SHALL be absent from the declaration block
- **AND** no `::webkit-scrollbar` rule SHALL target `.sidebar` outside of a `@media (max-width: 767px)` block
- **AND** the default selector SHALL remain free of a new scroll container and Block Formatting Context that would defeat descendant `position: sticky` elements

### Requirement: Sidebar hide-during-stream behaviour preserved

The hide-during-stream class toggle (`.sidebar--hidden-during-stream`), the empty-collapse rule (`.sidebar:empty { display: none; }`), the plugin relocation `watchPostEffect` in `ContentArea.vue`, and all template structure SHALL be preserved without modification by these layout rules.

#### Scenario: Hide-during-stream behaviour preserved

- **WHEN** an LLM streaming request is in flight and `useChatApi().isLoading === true` (per the existing "Sidebar transient hide during LLM streaming" requirement)
- **THEN** the `.sidebar--hidden-during-stream` class SHALL still be toggled on `<aside class="sidebar">` exactly as before
- **AND** the absence of desktop `top`, `max-height`, and `overflow-y` declarations SHALL NOT affect the hide-then-restore behaviour
