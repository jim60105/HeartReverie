# Settings Page

## Purpose

Dedicated settings page with sidebar navigation and content area for application configuration panels (prompt editor, future settings tabs).

## Requirements

### Requirement: Settings layout with sidebar and content area

`SettingsLayout.vue` SHALL render a content area containing a `<router-view />` for nested child routes, with a sidebar whose presentation depends on viewport width: a fixed ~200 px left column adjacent to the content at ≥ 768 px, and an off-canvas overlay drawer (see below) at ≤ 767 px where the content spans the full viewport width. The component SHALL be lazy-loaded for the `/settings` parent route, and resizing across the 768 px breakpoint SHALL NOT remount it or its child route component.

#### Scenario: Settings layout renders sidebar and content area on desktop

- **WHEN** the user navigates to any `/settings/*` route on a viewport ≥ 768 px
- **THEN** `SettingsLayout.vue` SHALL render, as a `display: flex` layout, a left sidebar (~200 px) containing tab navigation links and a back-to-reader button, plus a content area containing the matched child route's component via `<router-view />`

#### Scenario: Sidebar is fixed width on desktop

- **WHEN** the settings page is displayed on a viewport 768 px or wider
- **THEN** the sidebar SHALL have a fixed width of approximately 200 px and the content area SHALL fill the remaining horizontal space

#### Scenario: Settings layout content area is full-width on mobile

- **WHEN** the user navigates to any `/settings/*` route on a viewport ≤ 767 px
- **THEN** the content area SHALL span the full viewport width (no inline sidebar gutter), the sidebar SHALL NOT be part of the document flow, and `document.documentElement.scrollWidth === clientWidth` SHALL hold

#### Scenario: Crossing the 768 px breakpoint does not remount

- **WHEN** the viewport is resized from 1280 px to 443 px (or vice versa) within the same page session
- **THEN** `SettingsLayout` and its currently-rendered child route SHALL remain mounted (same Vue component instance, child state preserved), and the sidebar presentation SHALL switch between inline column and off-canvas drawer via reactive CSS / `useMediaQuery`

### Requirement: Settings sidebar collapses to an overlay drawer on mobile

At viewport widths ≤ 767 px, `SettingsLayout.vue` SHALL render its sidebar as a slide-in off-canvas drawer instead of a horizontal row of tab links. The closed drawer SHALL be off-screen, `inert`, `aria-hidden="true"`, and free of horizontal width. An icon toggle in the application header SHALL open it, and the drawer SHALL close on toggle re-activation, backdrop tap, `Escape`, or any router `afterEach` navigation, trapping focus while open and restoring it to the toggle on close.

#### Scenario: Drawer is closed by default on mobile and contributes no horizontal overflow

- **WHEN** the user navigates to `/settings/prompt-editor` on a 443 × 920 viewport for the first time
- **THEN** the `.sidebar-nav` drawer SHALL render in the closed state (transform / translation off-screen to the left), the document SHALL satisfy `documentElement.scrollWidth === clientWidth` (no horizontal page scroll), the drawer panel SHALL carry the `inert` attribute and `aria-hidden="true"`, and the toggle button SHALL be visible inside the application header (rendered via `AppHeader`'s `#leading` slot) with `aria-expanded="false"`
- **AND** the closed-state drawer SHALL be visually hidden via `transform/translation` off-screen to the left
- **AND** the closed state SHALL contribute no horizontal width, measured as `document.documentElement.scrollWidth === document.documentElement.clientWidth` on a 443 × 920 viewport

#### Scenario: Tapping the toggle opens the drawer with the active tab visible

- **WHEN** the user taps the toggle button (`☰`)
- **THEN** the drawer SHALL slide in from the left to width `min(280px, 80vw)`, the backdrop SHALL appear, the drawer SHALL lose the `inert` attribute, `aria-hidden` SHALL become `"false"`, the drawer panel SHALL carry `role="dialog"` and `aria-modal="true"` and an accessible name (via `aria-labelledby` or `aria-label`), the toggle's `aria-expanded` SHALL become `"true"`, focus SHALL move to the first focusable element inside the drawer (the back-to-reader button), and the currently-active tab SHALL be visible with its active-class highlight

#### Scenario: Tapping a tab navigates and auto-closes the drawer

- **GIVEN** the drawer is open on `/settings/prompt-editor`
- **WHEN** the user taps the `LLM` tab inside the drawer
- **THEN** Vue Router SHALL navigate to `/settings/llm`, the `router.afterEach` hook SHALL close the drawer (transform off-screen, `inert` reapplied, `aria-hidden="true"`, `aria-expanded="false"`), focus SHALL return to the toggle button, and the content area SHALL render the LLM settings component

#### Scenario: Escape key closes the drawer

- **GIVEN** the drawer is open and a router-link inside it has focus
- **WHEN** the user presses `Escape`
- **THEN** the drawer SHALL close, focus SHALL return to the toggle button, no navigation SHALL occur, and no `Escape` keydown SHALL propagate to other components

#### Scenario: Backdrop click closes the drawer

- **GIVEN** the drawer is open
- **WHEN** the user taps the backdrop element (any area outside the drawer panel)
- **THEN** the drawer SHALL close without navigation

#### Scenario: Drawer is not rendered on desktop

- **WHEN** the settings page is displayed on a viewport ≥ 768 px
- **THEN** the toggle button SHALL NOT be visible or focusable, the sidebar SHALL render as the existing fixed-width vertical column (~200 px), no `inert` attribute / `aria-hidden="true"` / backdrop element SHALL exist, and resizing from mobile → desktop SHALL NOT remount `SettingsLayout` (component-local state preserved)

#### Scenario: Resizing from desktop to mobile re-enables the drawer without remount

- **WHEN** the viewport is resized from 1280 px to 443 px within the same page session
- **THEN** the layout SHALL switch to the drawer-closed state (toggle visible, drawer off-canvas with `inert` + `aria-hidden="true"`), `SettingsLayout` SHALL NOT remount, and the currently-rendered child route SHALL stay mounted in the content area

#### Scenario: Focus stays trapped inside the open drawer

- **GIVEN** the drawer is open with the back-to-reader button followed by N settings router-links inside its focus order
- **WHEN** the user presses `Tab` past the last focusable element, or `Shift+Tab` past the first
- **THEN** focus SHALL wrap to the first / last focusable element respectively, and SHALL NOT escape to elements outside the drawer panel

#### Scenario: Toggle button styling matches header controls

- **GIVEN** the settings page is displayed at a viewport ≤ 767 px
- **WHEN** the drawer toggle renders
- **THEN** it SHALL be an icon-only `☰` button carrying `.header-btn` / `.header-btn--icon`, `padding: 4px 8px`, `font-size: 0.875rem`, `border-radius: 4px`, and ≈ 31 px height so the visible row of header buttons has a uniform height
- **AND** the toggle SHALL use the standard header-button `class set,` covering `.header-btn` and `.header-btn--icon`
- **AND** it SHALL be injected into `AppHeader.vue` via a `#leading` slot fill owned by `SettingsLayout.vue`, appearing as the left-most control only while a `/settings/*` route is active
- **AND** it SHALL carry `aria-controls` referencing the drawer's element id and `aria-expanded` reflecting open state
- **AND** the toggle SHALL NOT render inside the `SettingsLayout` content area

#### Scenario: Drawer markup stays a sibling of the routed content

- **WHEN** the drawer renders on mobile
- **THEN** it SHALL be a sibling of `<router-view />` inside the `SettingsLayout` template, not teleported to `<body>`, so it inherits the layout's stacking context and theme variables

#### Scenario: Drawer focus order follows DOM order

- **GIVEN** the drawer is open
- **WHEN** the user traverses its focusable elements
- **THEN** the focusable set SHALL be the back-to-reader button, every settings router-link, and any close button if one is rendered, in DOM order

#### Scenario: Open drawer renders a full-viewport backdrop

- **GIVEN** the drawer is open
- **WHEN** the user inspects the backdrop
- **THEN** it SHALL be `position: fixed; inset: 0` with a translucent dark background
- **AND** the drawer panel SHALL be `min(280px, 80vw)` wide so the backdrop remains tappable on narrow phones

#### Scenario: Background content is unreachable while the drawer is open

- **GIVEN** the drawer is open
- **WHEN** assistive technology or the keyboard traverses the page
- **THEN** page content outside the drawer SHALL be unreachable (for example via `inert` on the sibling content area, or the `aria-modal` semantics combined with the backdrop)
- **AND** the drawer panel SHALL have an accessible name via `aria-labelledby` (referencing a visually-hidden or visible heading inside the drawer) or `aria-label`

#### Scenario: Activating the toggle again closes the drawer

- **GIVEN** the drawer is open
- **WHEN** the user activates the toggle button
- **THEN** the drawer SHALL close and focus SHALL return to the toggle button

### Requirement: Sidebar tab navigation with router-link active state

The sidebar SHALL render navigation items as `<router-link>` elements pointing to each settings child route. The active tab SHALL be visually indicated using Vue Router's `active-class` (or `exact-active-class`) prop to apply a highlight style. Sidebar items SHALL be driven by the route configuration (e.g., iterating over the `/settings` route's `children` array or a derived list), making the tab system extensible without modifying the sidebar template.

#### Scenario: Active tab is visually highlighted
- **WHEN** the user is on `/settings/prompt-editor`
- **THEN** the "Prompt Editor" sidebar link SHALL have the active CSS class applied, visually distinguishing it from inactive tabs

#### Scenario: Sidebar items driven by route config
- **WHEN** a new child route is added to the `/settings` route definition
- **THEN** the sidebar SHALL render a corresponding navigation link without requiring changes to `SettingsLayout.vue`'s template

#### Scenario: Clicking a tab navigates to the child route
- **WHEN** the user clicks a sidebar tab link
- **THEN** Vue Router SHALL navigate to the corresponding child route and the content area SHALL render the matched component

### Requirement: Back-to-reader navigation

The sidebar SHALL include a `← 返回閱讀` button that exits the `/settings/*` area in one navigation to the last reading route, or to `/` when none was recorded. The last reading route is the most recent route whose path is neither exactly `/settings` nor `/settings/`-prefixed, and neither exactly `/tools` nor `/tools/`-prefixed; a loose `startsWith` predicate MUST NOT be used. A `router.afterEach` guard installed before `app.use(router)` SHALL record it as a portable identifier in memory only.

#### Scenario: Back button returns to last reading route after intra-settings navigation

- **WHEN** the user navigates `/storyA/storyB/chapter/3` → `/settings/prompt-editor` → `/settings/lore` → `/settings/llm` and then clicks `← 返回閱讀`
- **THEN** the application SHALL navigate to `/storyA/storyB/chapter/3` in a single transition, without passing through `/settings/lore` or `/settings/prompt-editor`

#### Scenario: Back button returns to home when no reading route was recorded

- **WHEN** the user opens `/settings/llm` as the first route in the SPA session (e.g., direct URL entry, fresh page load) and clicks `← 返回閱讀`
- **THEN** the application SHALL navigate to `/` (home) as the fallback

#### Scenario: Last reading route is updated when the user re-enters reading then re-enters settings

- **WHEN** the user navigates `/` → `/settings/llm` → `/storyA` → `/settings/lore` and then clicks `← 返回閱讀`
- **THEN** the application SHALL navigate to `/storyA` (the most recent non-`/settings` and non-`/tools` route), not to `/`

#### Scenario: Settings tab navigation does not overwrite the last reading route

- **WHEN** the user navigates `/storyA` → `/settings/prompt-editor` → `/settings/llm`
- **THEN** the recorded last reading route SHALL still be `/storyA` after the second settings navigation, because neither `/settings/prompt-editor` nor `/settings/llm` matches the reading-route criterion (their paths start with `/settings/`)

#### Scenario: Tools navigation does not overwrite the last reading route

- **WHEN** the user navigates `/storyA` → `/tools/new-series` → `/tools/import-character-card`
- **THEN** the recorded last reading route SHALL still be `/storyA` after the tools navigations, because both `/tools/new-series` and `/tools/import-character-card` have paths that start with `/tools/`

#### Scenario: Crossing between settings and tools does not overwrite the last reading route

- **WHEN** the user navigates `/storyA` → `/settings/prompt-editor` → `/tools/new-series` → `/settings/llm`
- **THEN** the recorded last reading route SHALL still be `/storyA`, because none of the three intermediate paths satisfies the reading-route criterion

#### Scenario: Top-level paths whose first segment starts with the substring `settings` ARE reading routes

- **WHEN** the user navigates to a story-shaped path such as `/settings-archive/my-story` (which matches the `story` route, NOT a settings route)
- **THEN** the navigation guard SHALL record this route as a reading route (because its path is neither exactly `/settings` nor starts with `/settings/`, and is neither exactly `/tools` nor starts with `/tools/`)
- **AND** a loose `startsWith("/settings")` predicate MUST NOT be used, because it would mis-classify such paths as settings routes

#### Scenario: Top-level paths whose first segment starts with the substring `tools` ARE reading routes

- **WHEN** the user navigates to a story-shaped path such as `/tools-archive/my-story` (which matches the `story` route, NOT a tools route)
- **THEN** the navigation guard SHALL record this route as a reading route (because its path is neither exactly `/tools` nor starts with `/tools/`)
- **AND** a loose `startsWith("/tools")` predicate MUST NOT be used, because it would mis-classify such paths as tools routes

#### Scenario: Captured route shape is portable

- **WHEN** the navigation guard captures a reading route
- **THEN** the captured value SHALL be an object exposing at minimum `name`, `params`, `query`, and `hash`, suitable as input to `router.push()`, rather than a raw fullPath string

#### Scenario: Guard captures direct entry to a reading URL

- **GIVEN** the `router.afterEach` guard is registered before `app.use(router)` so it observes the router-induced initial navigation
- **WHEN** the user loads a reading URL directly in a fresh SPA session
- **THEN** that route SHALL be recorded as the last reading route
- **AND** clicking `← 返回閱讀` SHALL navigate back to it

#### Scenario: Back button does not walk browser history

- **GIVEN** the user has intra-settings history and a recorded last reading route
- **WHEN** the user clicks `← 返回閱讀`
- **THEN** the application SHALL call `router.push()` with the recorded location and SHALL NOT call `router.back()` or otherwise walk browser history
- **AND** the browser's own back/forward buttons SHALL remain governed by Vue Router's default history behavior

#### Scenario: Capture predicate is shared with the tools back control

- **GIVEN** a future `← 返回閱讀` control hosted under `/tools/*` (for example inside `ToolsLayout`'s sidebar)
- **WHEN** that control needs a destination
- **THEN** it SHALL reuse the same captured record and capture predicate as the settings button; only the consumer surface differs

### Requirement: Settings route redirect to first tab

The `/settings` route (without a child path) SHALL redirect to the first available settings tab. Initially, this SHALL redirect to `/settings/prompt-editor`. The redirect SHALL be defined in the route configuration, not in `SettingsLayout.vue` component logic.

#### Scenario: Bare settings path redirects
- **WHEN** the user navigates to `/settings`
- **THEN** Vue Router SHALL redirect to `/settings/prompt-editor`

#### Scenario: Redirect defined in route config
- **WHEN** the `/settings` route definition is inspected
- **THEN** the redirect SHALL be declared as a `redirect` property on the parent route object, not as imperative navigation in a component

### Requirement: Extensible tab registration

The settings tab system SHALL be extensible by adding child routes to the `/settings` parent route. Each child SHALL declare `meta.title` (string, the sidebar display text) and MAY declare `meta.category` (string, grouping sibling tabs). The sidebar SHALL derive its items from route children and bucket them by `meta.category`, with unmapped or `"general"` categories in the default group and `"developer-tools"` in a separate group below.

#### Scenario: New tab added via route config only
- **WHEN** a developer adds a new child route `{ path: 'appearance', component: AppearancePage, meta: { title: '外觀設定' } }` to the `/settings` route
- **THEN** the sidebar SHALL automatically render a "外觀設定" link pointing to `/settings/appearance` under the default "一般" group without any template changes

#### Scenario: Tab order follows route definition order
- **WHEN** multiple child routes are defined under `/settings` within the same `meta.category`
- **THEN** the sidebar SHALL render those tabs in the same order as the children array in the route configuration

#### Scenario: Developer-tools category renders as a separate group
- **WHEN** a child route is registered with `meta.category: "developer-tools"`
- **THEN** the sidebar SHALL render that tab inside a "開發者工具 / Developer Tools" group separate from the default "一般 / General" group, and the developer-tools group SHALL render BELOW the default group

#### Scenario: Default group is shown when no category is declared
- **WHEN** a child route declares `meta` without a `category` field
- **THEN** the sidebar SHALL render that tab inside the default "一般 / General" group

#### Scenario: No second auth gate for developer tabs
- **WHEN** a user has passed the passphrase gate and navigates to a developer-tools tab
- **THEN** the SPA SHALL render the tab without requiring any additional query parameter, header, or confirmation
- **AND** no second authentication gate such as a `?dev=1` query string SHALL be required; the passphrase gate SHALL remain the sole auth boundary for the entire writer SPA

#### Scenario: Unmapped category falls back to its raw key

- **GIVEN** a child route registers `meta.category: "data"` and the sidebar has no label mapping for `data`
- **WHEN** the sidebar renders
- **THEN** the tab SHALL appear in its own group labelled by the raw category key, and a small static category-to-label map within the component MAY supply a human-readable label instead
- **AND** no template change SHALL be required to add the new category

#### Scenario: Explicit general category joins the default group

- **GIVEN** a child route declares `meta.category: "general"`
- **WHEN** the sidebar renders
- **THEN** the tab SHALL appear in the default "一般 / General" group at the top of the sidebar

### Requirement: Hook Inspector settings tab

The settings area SHALL include a child route at `/settings/hook-inspector` with `meta.title` set to a Traditional Chinese label (e.g. `Hook 檢視`) and `meta.category` set to `"developer-tools"`. The route SHALL lazy-load `HookInspectorPage.vue` from `reader-src/src/components/`. Behavioural details (fetch URL, conflict detection, error reporting, refresh behavior, etc.) are specified by the `hook-inspector` capability; this requirement only governs the route registration and sidebar placement.

#### Scenario: Hook Inspector route registered with developer-tools category
- **WHEN** the `/settings/hook-inspector` child route is registered
- **THEN** its `meta` SHALL include `{ title: <zh-TW label>, category: "developer-tools" }` and the sidebar SHALL render the link under the "開發者工具 / Developer Tools" group described in the modified "Extensible tab registration" requirement

### Requirement: LLM settings tab per story

The settings area SHALL register a child route `llm` of `/settings` (resolving to `/settings/llm`) with `meta.title` set to a zh-TW label such as `LLM 設定`, lazy-loading `LlmSettingsPage.vue`. The page SHALL let the user select an existing story and edit its LLM parameter overrides; each field SHALL have a "use default" toggle that omits the field from the save request body when ON. Load and save SHALL use the `useStoryLlmConfig` composable over `GET` and `PUT /api/:series/:name/config`.

#### Scenario: Sidebar exposes the LLM settings tab via route config
- **WHEN** the `/settings/llm` child route is registered with `meta.title: 'LLM 設定'`
- **THEN** the sidebar SHALL render a "LLM 設定" link pointing to `/settings/llm` without any changes to the sidebar template

#### Scenario: Page loads current overrides for the selected story
- **GIVEN** the user is on `/settings/llm` and selects a story whose `_config.json` contains `{ "temperature": 0.7 }`
- **WHEN** the page finishes loading the story config
- **THEN** the temperature field SHALL display `0.7` with its "use default" toggle OFF, and every other field's "use default" toggle SHALL be ON

#### Scenario: Save sends only non-default fields
- **GIVEN** the user has toggled "use default" OFF only for temperature and entered `0.3`
- **WHEN** the user clicks the Save button
- **THEN** the frontend SHALL issue `PUT /api/:series/:name/config` with body `{ "temperature": 0.3 }` and SHALL NOT include any other LLM field

#### Scenario: Toggling "use default" on removes the field on save
- **GIVEN** the form currently has temperature loaded as `0.9` with its "use default" toggle OFF
- **WHEN** the user toggles the temperature "use default" toggle ON and clicks Save
- **THEN** the frontend SHALL issue `PUT /api/:series/:name/config` with body `{}`

#### Scenario: API error surfaces through toast notifications
- **WHEN** the Save request returns a non-2xx response
- **THEN** the page SHALL show an error toast using the existing toast notification mechanism and SHALL leave the form values unchanged so the user can retry

#### Scenario: Page exposes every overridable LLM parameter

- **WHEN** the user opens `/settings/llm` for a selected story
- **THEN** the page SHALL offer editable fields for `model`, `temperature`, `frequencyPenalty`, `presencePenalty`, `topK`, `topP`, `repetitionPenalty`, `minP`, and `topA`
- **AND** all user-facing text SHALL be in Traditional Chinese (zh-TW)

### Requirement: Settings drawer and content scroll independently within the viewport

At viewport widths ≥ 768 px, `SettingsLayout.vue` SHALL cap the layout to the viewport height so the sticky `<header>` stays on screen and the sidebar and content columns scroll independently inside their own containers. The document body SHALL NOT scroll vertically on any `/settings/*` route at those widths. At ≤ 767 px the mobile drawer rules SHALL continue to apply and the desktop independent-scroll guarantee SHALL NOT apply.

#### Scenario: Long sidebar scrolls within the aside on desktop

- **GIVEN** the user is on a `/settings/*` route at 1280 × 720 viewport with so many plugin/developer-tools tabs registered that the sidebar's natural content height exceeds the viewport
- **WHEN** the user scrolls inside `#settings-drawer`
- **THEN** the aside's internal scroll position SHALL advance, the `<main class="settings-content">` element's `scrollTop` SHALL remain `0`, the sticky `<header>` SHALL remain fully visible, and `document.documentElement.scrollTop` SHALL remain `0`

#### Scenario: Long routed content scrolls within the main on desktop

- **GIVEN** the user is on `/settings/lore` at 1280 × 720 viewport with a lore list whose natural height exceeds the viewport
- **WHEN** the user scrolls inside `.settings-content`
- **THEN** the main's internal scroll position SHALL advance, `#settings-drawer` element's `scrollTop` SHALL remain `0`, the sticky `<header>` SHALL remain fully visible, and `document.documentElement.scrollTop` SHALL remain `0`

#### Scenario: Document body does not scroll on any settings route at desktop widths

- **WHEN** the user navigates to any `/settings/*` route at a viewport ≥ 768 px (audited at 1280 × 720 and 768 × 1024)
- **THEN** `document.documentElement.scrollHeight` SHALL be less than or equal to `document.documentElement.clientHeight + 1` (no body-level vertical scrollbar), regardless of how tall the sidebar or content's natural heights are

#### Scenario: Computed styles enforce the scroll containers

- **WHEN** the user is on a `/settings/*` route at a viewport ≥ 768 px
- **THEN** `getComputedStyle(.settings-layout).height` SHALL equal the viewport height (within 1 px), `getComputedStyle(.settings-body)` SHALL include `min-height: 0px` and `overflow: hidden`, `getComputedStyle(#settings-drawer)` SHALL include `min-height: 0px` and `overflow-y: auto`, and `getComputedStyle(.settings-content)` SHALL include `min-height: 0px` and `overflow-y: auto`
- **AND** the content `<main>` (`.settings-content`) SHALL set `overflow-y: auto; min-height: 0` so long routed content scrolls inside the main element

#### Scenario: Layout height cap and flex containers are declared

- **WHEN** the user is on a `/settings/*` route at a viewport ≥ 768 px
- **THEN** `.settings-layout` SHALL cap its height with `100dvh`, declaring `100vh` first as a `dvh`-unaware fallback, and no `min-height: 100vh` SHALL let it grow past the viewport
- **AND** `.settings-body` SHALL fill the remaining space below the header as a flex container with `flex: 1; min-height: 0; overflow: hidden`
- **AND** the desktop sidebar SHALL be the `#settings-drawer` `<aside>` with class `.settings-sidebar` (without `.is-mobile`)

#### Scenario: Mobile behavior unaffected

- **WHEN** the user is on a `/settings/*` route at a viewport ≤ 767 px
- **THEN** the desktop-only independent-scroll guarantee SHALL NOT be required, the mobile drawer SHALL render per "Settings sidebar collapses to an overlay drawer on mobile", and the mobile content scroll behavior SHALL remain whatever it was before this change (no regression on mobile)

### Requirement: Theme settings tab

The settings area SHALL register a child route `theme` of `/settings` (resolving to `/settings/theme`) with `meta.title` set to `主題`, lazy-loading `ThemeSettingsPage.vue`. The page SHALL render a `<select>` populated from `GET /api/themes` and SHALL bind changes to `useTheme().selectTheme(id)`, which persists the choice to `localStorage` and applies the theme to `document.documentElement`. All user-facing text SHALL be Traditional Chinese (zh-TW).

#### Scenario: Sidebar exposes the theme tab via route config
- **WHEN** the `/settings/theme` child route is registered with `meta.title: '主題'`
- **THEN** the existing settings sidebar SHALL render a tab labelled `主題` linking to `/settings/theme` without any sidebar-component code change (per the existing "Extensible tab registration" requirement)

#### Scenario: Theme dropdown lists all themes from the backend
- **GIVEN** `GET /api/themes` returns `[{"id":"default","label":"浮心夜夢"},{"id":"light","label":"日光"},{"id":"dark","label":"暗夜"}]`
- **WHEN** the user navigates to `/settings/theme`
- **THEN** the page SHALL render a `<select>` containing exactly those three options with the labels shown to the user

#### Scenario: Selecting a theme applies it and persists the choice
- **GIVEN** the user is on `/settings/theme`
- **WHEN** the user changes the selection from `default` to `light`
- **THEN** `document.documentElement.style.getPropertyValue("--text-main")` SHALL update to the `light` theme's value, AND `localStorage.getItem("heartReverie.themeId")` SHALL equal `"light"`

### Requirement: Dynamic plugin settings tabs

The sidebar SHALL discover plugins declaring `settingsSchema` via `/api/plugins` (`hasSettings: true`) and render, for each, a link labelled with the manifest `displayName` and targeting `/settings/plugins/:name`, where `:name` is the plugin slug. The settings router SHALL register a wildcard child route `plugins/:name` that lazy-loads a generic `PluginSettingsPage.vue`. `SettingsLayout.vue` SHALL set each `PluginTab.label` from `displayName` and SHALL NOT fall back to `name`.

#### Scenario: Plugin with settings appears in sidebar with zh-TW label

- **WHEN** the user navigates to any `/settings/*` route and a loaded plugin (e.g. `chapter-bookmark`) declares `settingsSchema` and a manifest `displayName` of `"章節書籤"`
- **THEN** the sidebar SHALL display a `<router-link>` under the "插件" section whose visible text is `章節書籤`
- **AND** the link's `:to` SHALL resolve to `/settings/plugins/chapter-bookmark` (using the plugin slug `name`, not `displayName`)
- **AND** the link's Vue `:key` SHALL be the slug `name`
- **AND** `reader-src/src/components/SettingsLayout.vue` SHALL construct each `PluginTab` view-model by reading `displayName` from the `/api/plugins` payload

#### Scenario: Plugin slug is preserved in route param

- **WHEN** the user clicks a plugin's sidebar link
- **THEN** the destination route SHALL be `/settings/plugins/<slug>` where `<slug>` is the plugin's `name` field
- **AND** bookmarked or shared URLs of the form `/settings/plugins/<slug>` SHALL continue to resolve correctly regardless of any change to that plugin's `displayName`

#### Scenario: Plugin settings page renders schema-driven form

- **WHEN** the user navigates to `/settings/plugins/sd-webui-image-gen`
- **THEN** the page SHALL fetch the plugin's settings schema and current values, and render form inputs matching the schema types (text for string, number input for integer/number, select for enum, checkbox for boolean)

#### Scenario: Settings saved via form submission

- **WHEN** the user modifies a field and clicks save on the plugin settings page
- **THEN** the page SHALL PUT the updated values to `/api/plugins/:name/settings` and display a success notification

#### Scenario: Dynamic dropdown options from x-options-url

- **WHEN** a schema field declares `x-options-url: "/api/plugins/sd-webui-image-gen/proxy/sd-models"`
- **THEN** the settings form SHALL fetch that URL and render the response as dropdown `<option>` elements for that field

#### Scenario: Backend plugin loader guarantees a non-empty displayName

- **GIVEN** a plugin manifest omits `displayName` or declares it empty
- **WHEN** the backend manifest loader processes `/api/plugins`
- **THEN** it SHALL reject the plugin, so every record returned by `/api/plugins` carries a non-empty `displayName`

#### Scenario: Settings storage key remains the slug

- **WHEN** the user saves settings for the plugin at `/settings/plugins/chapter-bookmark`
- **THEN** the persisted settings SHALL be stored under the slug `chapter-bookmark`, regardless of its `displayName`

### Requirement: Plugin settings page renders zh-TW displayName in heading and save notification

`reader-src/src/components/PluginSettingsPage.vue` SHALL render the page-title heading and the save-success notification body using the current plugin's `displayName` (the zh-TW manifest label), not the slug. All non-visible identifiers — the route param, `/api/plugins/:name/...` API URLs, the settings-storage key, and the `name` emitted on `plugin-settings:changed` — SHALL keep using the slug. `displayName` SHALL be read from the `/api/plugins` payload by matching the route slug.

#### Scenario: Plugin settings page heading renders displayName

- **WHEN** the user navigates to `/settings/plugins/dialogue-colorize` and the plugin's manifest declares `displayName: "對話著色"`
- **THEN** the page SHALL render `<h2 class="page-title">對話著色 設定</h2>`
- **AND** the heading SHALL NOT contain the slug `dialogue-colorize`

#### Scenario: Save notification uses displayName

- **WHEN** the user saves changes on the plugin settings page for `dialogue-colorize` (with `displayName: "對話著色"`) and the PUT request succeeds
- **THEN** the success toast body SHALL include `對話著色` (the `displayName`)
- **AND** the toast body SHALL NOT include the slug `dialogue-colorize`

#### Scenario: API URLs and route param continue to use the slug

- **WHEN** the user is on `/settings/plugins/dialogue-colorize` and the page issues fetches for schema, settings, schema-meta, and validation, or PUTs the save request
- **THEN** every request URL SHALL be of the form `/api/plugins/dialogue-colorize/...` (the slug `name`, unchanged)
- **AND** the `plugin-settings:changed` event emitted after a successful save SHALL carry `name: "dialogue-colorize"` (the slug, not the `displayName`)
- **AND** route resolution, browser history, and shared/bookmarked URLs SHALL be unaffected by any change to that plugin's `displayName`
- **AND** the route param SHALL be `pluginName`, used unchanged as the URL parameter, Vue `:key`, and settings-storage key

### Requirement: Plugin settings pages do not share state

The plugin settings page SHALL create a new page instance for every plugin that the user opens. A timer or an answer that belongs to one plugin SHALL NOT change the page of another plugin, and the event `plugin-settings:changed` SHALL name the plugin whose settings were saved.

#### Scenario: Another plugin is opened before the validation starts
- **WHEN** the user edits a field and opens another plugin's settings before the validation delay has passed
- **THEN** the page SHALL send no validation request for that edit, for either plugin

#### Scenario: Settings arrive after another plugin was opened
- **WHEN** the settings of the first plugin arrive after the user has opened the second plugin
- **THEN** the page SHALL still show the settings of the second plugin

#### Scenario: Validation answer arrives after another plugin was opened
- **WHEN** the validation answer for the first plugin reports an error after the user has opened the second plugin
- **THEN** the page of the second plugin SHALL show no error from it and its save button SHALL stay enabled

#### Scenario: Save finishes after another plugin was opened
- **WHEN** the server confirms a save for the first plugin after the user has opened the second plugin
- **THEN** `plugin-settings:changed` SHALL carry the name and the saved settings of the first plugin
- **AND** the page SHALL still show the settings of the second plugin

#### Scenario: Page is left
- **WHEN** the user edits a field and leaves the plugin settings before the validation delay has passed
- **THEN** the page SHALL send no validation request for that edit

### Requirement: Only the latest validation counts

The plugin settings page SHALL ignore the answer to a live validation request when it has sent a newer one or when the user has reset the form since.

#### Scenario: Answers arrive in the wrong order
- **WHEN** the answer to an older validation reports an error after the answer to a newer one reported none
- **THEN** the page SHALL show no error and its save button SHALL stay enabled

#### Scenario: Form is reset before the validation starts
- **WHEN** the user edits a field and resets the form before the validation delay has passed
- **THEN** the page SHALL send no validation request for that edit

#### Scenario: Form is reset before the answer arrives
- **WHEN** the answer to a validation request reports an error after the user has reset the form
- **THEN** the page SHALL show no error and its save button SHALL stay enabled

### Requirement: A failed save is reported and keeps the edits

When saving plugin settings fails, the reader SHALL show an error notification that contains the `displayName` of the plugin and the reason, also when the user has left the page since. The page SHALL keep showing the form with the edits of the user.

#### Scenario: Server reports an error
- **WHEN** the user saves changed settings and the server answers with an error
- **THEN** the reader SHALL show an error notification
- **AND** the fields SHALL still contain the changed values

#### Scenario: Server rejects a field
- **WHEN** the server answers with a list of errors for single fields
- **THEN** the page SHALL show these errors, and the reader SHALL show an error notification

#### Scenario: Save fails after the page was left
- **WHEN** the user leaves the page while a save request is running, and the request then fails
- **THEN** the reader SHALL show an error notification

### Requirement: Saved settings that cannot be loaded

When the reader cannot load the saved settings of a plugin, it SHALL report this with the reason. On opening the page it SHALL show the message instead of the form, so that nobody saves an empty form over the saved settings. On a reset it SHALL show an error notification and keep the edits.

#### Scenario: Reset fails
- **WHEN** the user resets the form and the request for the saved settings fails or the server answers with an error
- **THEN** the reader SHALL show an error notification that contains the `displayName` of the plugin
- **AND** the fields SHALL still contain the edits

#### Scenario: Opening the page fails
- **WHEN** the user opens the settings of a plugin, and the schema loads but the saved settings do not
- **THEN** the page SHALL show an error message and no form
- **AND** when the server reports an unreadable settings file, the requirement "Unreadable settings files are reported" SHALL apply in addition

### Requirement: Unreadable settings files are reported

When `GET /api/plugins` marks a plugin with `settingsUnreadable`, the reader SHALL show one warning notification on loading the plugins that contains the `displayName` of every such plugin. The settings page of the plugin SHALL show the path of the file instead of the form, and a button that calls `POST /api/plugins/:name/settings/set-aside` and then loads the settings again and emits them as `plugin-settings:changed`.

#### Scenario: Notification
- **WHEN** the reader loads the plugins, and one of two plugins has `settingsUnreadable: true`
- **THEN** it SHALL show one warning notification that names this plugin and not the other one

#### Scenario: File is set aside
- **WHEN** the user presses the button on the settings page and the server renames the file
- **THEN** the page SHALL show the name of the backup in a notification, and the form with the defaults
- **AND** the frontend of the plugin SHALL receive the defaults without a reload of the page

#### Scenario: Setting aside fails
- **WHEN** the user presses the button and the server answers with an error
- **THEN** the reader SHALL show an error notification, and the page SHALL still offer the button

#### Scenario: Saving is refused
- **WHEN** the user saves the form and the server answers with the type `plugin-settings:unreadable`
- **THEN** the reader SHALL show an error notification, and the fields SHALL still contain the edits
