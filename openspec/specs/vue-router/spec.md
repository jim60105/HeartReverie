# Vue Router

## Purpose

Manages client-side routing using Vue Router with HTML5 history mode, defining resource-oriented URL structure for story/chapter navigation.

## Requirements

### Requirement: Router instance and history mode

The application SHALL create a Vue Router instance using `createRouter()` with `createWebHistory()` for HTML5 history mode. The router SHALL be installed on the Vue app via `app.use(router)` in `main.ts`. The router instance SHALL be exported from a dedicated `router/index.ts` module for use by composables.

#### Scenario: Router installed on Vue app
- **WHEN** the Vue application is created in `main.ts`
- **THEN** a Vue Router instance with `createWebHistory()` SHALL be installed via `app.use(router)` before `app.mount()`

#### Scenario: Router module exports instance
- **WHEN** a composable or component imports from `@/router`
- **THEN** the default export SHALL be the configured Vue Router instance

### Requirement: Route definitions

The application SHALL define a root route `/`, a story route `/:series/:story`, a chapter route `/:series/:story/chapter/:chapter`, plus `/settings` and `/tools` parent routes. The parents SHALL use lazy-loaded `SettingsLayout` and `ToolsLayout` components outside the main layout, redirecting to `/settings/prompt-editor` and `/tools/new-series`. `/tools` children SHALL come from `toolsChildren`, and `:chapter` SHALL be the 1-indexed sequential position in sorted order, not `ChapterData.number`.

#### Scenario: Story route loads story at chapter 1
- **WHEN** the user navigates to `/:series/:story` (e.g., `/my-series/my-story`)
- **THEN** the router SHALL resolve the route with `series` and `story` params, and the application SHALL load the story starting at chapter position 1 (the first chapter in sorted order)

#### Scenario: Chapter route loads specific chapter by position
- **WHEN** the user navigates to `/:series/:story/chapter/:chapter` (e.g., `/my-series/my-story/chapter/3`)
- **THEN** the router SHALL resolve the route with `series`, `story`, and `chapter` params, and the application SHALL navigate to the 3rd chapter in sorted order (0-indexed: `currentIndex = 2`)
- **AND** route params SHALL be typed as strings and parsed to appropriate types by consuming composables, with `series` and `story` loading the specified story

#### Scenario: Invalid chapter position defaults to last chapter
- **WHEN** the user navigates to a chapter route where `:chapter` exceeds the total number of chapters
- **THEN** the application SHALL clamp the chapter index to the last available chapter

#### Scenario: Chapter numbers not starting from 1 are transparent to URL
- **WHEN** a story has chapters numbered 29–64 (36 total) and the URL is `/s/n/chapter/1`
- **THEN** the application SHALL display the first chapter (number 29) — the URL "1" means "first in sorted order", not "chapter number 1"

#### Scenario: Settings parent route redirects to first tab
- **WHEN** the user navigates to `/settings`
- **THEN** the router SHALL redirect to `/settings/prompt-editor`

#### Scenario: Settings layout is lazy-loaded
- **WHEN** the `/settings` route is matched for the first time
- **THEN** the `SettingsLayout` component SHALL be loaded via dynamic `import()` (lazy-loading), not included in the initial bundle
- **AND** `SettingsLayout` SHALL render as the `/settings` route's component and SHALL NOT be nested under `MainLayout`

#### Scenario: Prompt editor page renders within settings layout
- **WHEN** the user navigates to `/settings/prompt-editor`
- **THEN** the router SHALL render `PromptEditorPage.vue` inside the `SettingsLayout`'s `<router-view />` content area

#### Scenario: Tools parent route redirects to first tool
- **WHEN** the user navigates to `/tools`
- **THEN** the router SHALL redirect to `/tools/new-series`

#### Scenario: Tools layout is lazy-loaded
- **WHEN** the `/tools` route is matched for the first time
- **THEN** the `ToolsLayout` component SHALL be loaded via dynamic `import()` and SHALL NOT appear in the initial bundle

#### Scenario: Quick-Add page renders within tools layout
- **WHEN** the user navigates to `/tools/new-series`
- **THEN** the router SHALL render `QuickAddPage.vue` inside the `ToolsLayout`'s `<router-view />` content area

#### Scenario: Import-character-card page renders within tools layout
- **WHEN** the user navigates to `/tools/import-character-card`
- **THEN** the router SHALL render `ImportCharacterCardPage.vue` inside the `ToolsLayout`'s `<router-view />` content area

#### Scenario: Tools child routes declare names and titles
- **WHEN** inspecting the router configuration
- **THEN** `/tools/new-series` SHALL have route name `tools-new-series` and `meta.title = "快速新增"`, and `/tools/import-character-card` SHALL have route name `tools-import-character-card` and `meta.title = "ST 角色卡轉換工具"`

#### Scenario: toolsChildren drives the /tools children
- **WHEN** inspecting the router configuration
- **THEN** the `/tools` route's `children` array SHALL be the exported `toolsChildren` array, so the router config and the tools menu render exactly the same set of child routes
- **AND** the export SHALL be declared as `toolsChildren: RouteRecordRaw[]`, supplied in parallel to the `settingsChildren` pattern

### Requirement: No conflict with backend routes

Frontend route definitions SHALL NOT match paths beginning with `/api/`, `/plugins/`, `/assets/`, or `/js/`. These prefixes are reserved for backend API endpoints, plugin module serving, static assets, and legacy compatibility routes respectively.

#### Scenario: API path not matched by router
- **WHEN** the browser requests `/api/stories`
- **THEN** the Vue Router SHALL NOT intercept the request; it SHALL be handled by the backend

#### Scenario: Plugin path not matched by router
- **WHEN** the browser requests `/plugins/status/frontend.js`
- **THEN** the Vue Router SHALL NOT intercept the request; it SHALL be handled by the backend

### Requirement: Catch-all route for unmatched paths

The router SHALL define a catch-all route that matches any path not matched by the defined routes. This catch-all SHALL redirect to the root route `/` to prevent users from landing on a blank page.

#### Scenario: Unknown path redirects to root
- **WHEN** the user navigates to an undefined path (e.g., `/nonexistent/path`)
- **THEN** the router SHALL redirect to `/`
