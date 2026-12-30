# Story Selector

## Purpose

Frontend story browser panel for selecting and creating stories via the backend API.

## Requirements

### Requirement: Series selection

The frontend SHALL display a `StorySelector.vue` component with a series dropdown populated from `GET /api/stories`, whose list and selection live as reactive state in the `useStorySelector()` composable. Selecting a series SHALL reactively repopulate the story dropdown for that series. Every fetch SHALL carry the `X-Passphrase` header via `getAuthHeaders()` from `useAuth()`.

#### Scenario: Series dropdown population
- **WHEN** the `StorySelector.vue` component is mounted
- **THEN** the `useStorySelector()` composable SHALL fetch the list of series from `GET /api/stories` with the `X-Passphrase` header and populate the reactive `seriesList` ref, which the component renders as dropdown options

#### Scenario: Series selection triggers story list update
- **WHEN** the user selects a series from the dropdown (bound via `v-model` to the reactive `selectedSeries` ref)
- **THEN** the `useStorySelector()` composable SHALL call `GET /api/stories/:series` with the `X-Passphrase` header and update the reactive `storyList` ref, which the component renders as story dropdown options

### Requirement: Story selection

The `StorySelector.vue` component SHALL display a dropdown or input for selecting a story name within the currently selected series, bound to the reactive `selectedStory` ref from the `useStorySelector()` composable. The dropdown SHALL be populated reactively from the composable's `storyList` ref. The user SHALL also be able to type a new story name that does not yet exist.

#### Scenario: Story dropdown population
- **WHEN** a series is selected and the `storyList` ref updates
- **THEN** the story dropdown SHALL reactively display the available story names for that series

#### Scenario: Custom story name input
- **WHEN** the user types a story name that does not appear in the dropdown
- **THEN** the input SHALL accept the custom name for use with new story creation

### Requirement: New story creation

The `StorySelector.vue` component SHALL allow the user to create a new story by entering a story name and triggering `POST /api/stories/:series/:name/init`. All fetch requests SHALL include the `X-Passphrase` header via the `getAuthHeaders()` function from the `useAuth()` composable. This SHALL create the story directory and an empty `001.md` file. After creation, the story SHALL be automatically selected and loaded — the auto-load after create behavior SHALL be preserved.

#### Scenario: Create a new story
- **WHEN** the user enters a new story name and triggers creation
- **THEN** the composable SHALL POST to `/api/stories/:series/:name/init` with the `X-Passphrase` header, and upon success, auto-select and load the newly created story

#### Scenario: Create story that already exists
- **WHEN** the user triggers creation for a story name that already exists
- **THEN** the frontend SHALL load the existing story without error (the backend returns HTTP 200 without modifying existing files)

### Requirement: Story loading

When a story is selected (by dropdown or after creation), `StorySelector.vue` SHALL load it into the backend context via `useChapterNav().loadFromBackend()`. It SHALL call `navigateToStory()` (`router.push({ name: 'story', params: { series, story } })`) ONLY on a reading route per `isReadingRoute(route.path)`; on `/settings/*` or `/tools/*` it SHALL NOT navigate. Loads from those routes SHALL pass `{ syncRoute: false }` so `useChapterNav` does not `router.replace()` to the chapter route.

#### Scenario: Load story from backend via router
- **WHEN** the user selects a story from the story selector
- **THEN** the `StorySelector.vue` component SHALL call `router.push({ name: 'story', params: { series, story } })` to navigate to the story route, and the `useChapterNav()` composable SHALL react to the route params to load chapters

#### Scenario: Switch between stories via router
- **WHEN** the user selects a different story while one is already loaded
- **THEN** the component SHALL call `router.push()` for the new story route, and `useChapterNav()` SHALL detect the route param change, clear current state, and load the newly selected story

#### Scenario: Story creation navigates to new story
- **WHEN** a new story is successfully created via `POST /api/stories/:series/:name/init`
- **THEN** the component SHALL call `router.push()` to navigate to the new story route instead of emitting a `load` event

#### Scenario: Load story from settings keeps user on settings page

- **WHEN** the user is on `/settings/prompt-editor` and selects a series + story from `StorySelector` then clicks 載入
- **THEN** `loadFromBackend(series, story, undefined, { syncRoute: false })` SHALL be called, the header `folderName` SHALL update to `series / story`, the URL SHALL remain `/settings/prompt-editor`, the prompt preview SHALL be able to render with the loaded story's state, and the per-story LLM config SHALL reflect the loaded story

#### Scenario: Load story from tools keeps user on tools page

- **WHEN** the user is on `/tools/<any>` and selects a story via `StorySelector` then clicks 載入
- **THEN** `loadFromBackend(...)` SHALL be invoked with `{ syncRoute: false }`, the URL SHALL remain on the tools page, AND `navigateToStory()` SHALL NOT be called
- **AND** `settings/tools` routes SHALL be non-reading routes, so `navigateToStory()` SHALL NOT be called from them

#### Scenario: Create story from settings keeps user on settings page

- **WHEN** the user is on `/settings/lore` and creates a new story via the `StorySelector` form
- **THEN** after `createStory()` resolves, `loadFromBackend(series, newName, undefined, { syncRoute: false })` SHALL be invoked, the URL SHALL remain `/settings/lore`, and the lore browser SHALL reflect the newly created (empty) story's lore directory

#### Scenario: Load story from reader navigates as before

- **WHEN** the user is on `/{series}/{story}/chapter/N` and picks a different story
- **THEN** `loadFromBackend(...)` MAY be invoked OR the route watcher in `useChapterNav` MAY handle the load via the route param change; in either case `navigateToStory(series, story)` SHALL be called and the URL SHALL change to the new story's route

#### Scenario: Header reflects loaded story regardless of origin route

- **WHEN** a story has been loaded via `StorySelector` from any route (reading, settings, or tools)
- **THEN** the header SHALL display `series / story` via the shared `folderName` ref from `useChapterNav`, and SHALL NOT display `尚未選擇故事`

### Requirement: useStorySelector composable

`useStorySelector()` SHALL manage story selection state with Vue's Composition API, exposing reactive `seriesList`, `storyList`, `selectedSeries`, and `selectedStory` refs plus `fetchSeries(): Promise<void>`, `fetchStories(series: string): Promise<void>`, and `createStory(series: string, name: string): Promise<void>`. All its API calls SHALL use `getAuthHeaders()` from `useAuth()`. It SHALL watch the route's `:series` and `:story` params and sync the two selection refs accordingly.

#### Scenario: Composable provides reactive state
- **WHEN** `useStorySelector()` is called from the `StorySelector.vue` component
- **THEN** the component SHALL receive reactive refs for `seriesList`, `storyList`, `selectedSeries`, and `selectedStory` that drive the template bindings

#### Scenario: API calls include auth headers
- **WHEN** the composable fetches series or stories from the backend
- **THEN** all fetch requests SHALL include the `X-Passphrase` header obtained from `useAuth().getAuthHeaders()`

#### Scenario: Route params sync to composable state
- **WHEN** the user navigates to `/my-series/my-story` via URL or browser history
- **THEN** the composable SHALL detect the route params and set `selectedSeries` to `'my-series'` and `selectedStory` to `'my-story'`, updating the story selector UI

### Requirement: StorySelector component events

The `StorySelector.vue` component SHALL use `router.push()` for story navigation instead of emitting a `load` event. The `defineEmits` for the `load` event SHALL be removed. The component SHALL import `useRouter()` from `vue-router` to perform programmatic navigation.

#### Scenario: Story selection navigates via router
- **WHEN** the user selects a story from the dropdown
- **THEN** the component SHALL call `router.push({ name: 'story', params: { series: selectedSeries, story: selectedStory } })` instead of emitting a `load` event

#### Scenario: Story creation navigates via router
- **WHEN** a new story is successfully created via `POST /api/stories/:series/:name/init`
- **THEN** the component SHALL call `router.push()` to navigate to the new story's route

### Requirement: Collapsed toggle label after story selection

The `StorySelector.vue` `<summary>` SHALL render its label from `selectedStory`. When it is empty, the summary SHALL show the text `📖 故事選擇` and set no `aria-label`; when non-empty, it SHALL show only the glyph `📖` and set `aria-label="故事選擇"` on the `<summary>` itself, and the glyph MAY be marked `aria-hidden="true"`. Collapsed and expanded forms SHALL share the `themed-btn selector-toggle` styling so the toggle does not shift — only the text differs.

#### Scenario: Full label when no story selected

- **WHEN** the `StorySelector.vue` is mounted with `selectedStory === ""`
- **THEN** the summary SHALL render the visible text `📖 故事選擇` and SHALL NOT carry an `aria-label` attribute

#### Scenario: Glyph-only label after story selected

- **WHEN** the user picks a story from the dropdown and `selectedStory` becomes a non-empty string
- **THEN** the summary SHALL render only the glyph `📖` and the `<summary>` element itself SHALL carry `aria-label="故事選擇"`

#### Scenario: Label restores after story is cleared

- **WHEN** `selectedStory` reverts to the empty string (e.g., user clears the selection)
- **THEN** the summary SHALL re-render the full `📖 故事選擇` label and the `aria-label` attribute SHALL be removed

### Requirement: Failed creation of a story is shown

When the server refuses to create a story, `StorySelector.vue` SHALL show the reason in an element with `role="alert"`, keep the typed name, and SHALL NOT load or open a story. The message SHALL disappear with the next attempt.

#### Scenario: Server refuses
- **WHEN** `createStory()` rejects with an error
- **THEN** the selector SHALL show the message of the error, and the text field SHALL still contain the name
