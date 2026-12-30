# Spec delta: chapter-navigation

## MODIFIED Requirements

### Requirement: Navigation and loadFromBackend semantics

`next()` and `previous()` SHALL update `currentIndex`, whose `watch` calls `syncRoute()` to update the URL. `loadFromBackend(series, story, startChapter?, options?)` SHALL load chapters, set `currentIndex` to `startChapter` (clamped) or `0`, and, unless `options.syncRoute === false`, call `syncRoute()`. Story navigation SHALL use `navigateToStory()` (`router.push()`); on non-reading routes it SHALL load with `{ syncRoute: false }`, and `syncRoute()` SHALL do nothing.

#### Scenario: next() updates route
- **WHEN** the user clicks the Next button viewing chapter 3 of 10
- **THEN** `next()` SHALL increment `currentIndex` to `3`, and the `watch(currentIndex)` effect SHALL call `syncRoute()` → `router.replace()` to update the URL to `/:series/:story/chapter/4`

#### Scenario: Story loading triggers via route watcher
- **WHEN** the story selector calls `navigateToStory('my-series', 'my-story')` which pushes to `/:series/:story`
- **THEN** the route watcher in `useChapterNav` SHALL detect the series/story params change and call `loadFromBackend()` to load the story's chapters

#### Scenario: loadFromBackend with syncRoute:false does not change URL
- **WHEN** a caller invokes `loadFromBackend('my-series', 'my-story', undefined, { syncRoute: false })` while the current route is `/settings/prompt-editor`
- **THEN** chapters SHALL be loaded, `folderName` SHALL be set to `my-series / my-story`, the `story:switch` hook SHALL dispatch, and `router.replace()` SHALL NOT be called — the URL SHALL remain `/settings/prompt-editor`

#### Scenario: Chapter index changes on a settings page
- **WHEN** chapter 5 of a story is loaded, the user opens a page below `/settings/` or `/tools/`, and another story is loaded there or the server announces new chapters
- **THEN** `currentIndex` SHALL change, and `router.replace()` SHALL NOT be called

#### Scenario: loadFromBackend without options preserves existing behavior
- **WHEN** an existing caller invokes `loadFromBackend('my-series', 'my-story')` without the `options` parameter on a reading route
- **THEN** the behavior SHALL be unchanged from before this change: chapters load AND `syncRoute()` is invoked to update the URL to the chapter route
