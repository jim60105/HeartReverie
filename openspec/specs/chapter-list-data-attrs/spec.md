# Chapter List Data Attributes

## Purpose

Exposes chapter navigation state via HTML data attributes on the AppHeader navigation controls, enabling plugins to discover and annotate the chapter navigation area without coupling to Vue component internals.

## Requirements

### Requirement: Chapter navigation data attributes

The `AppHeader.vue` component SHALL render a `<nav data-chapter-list>` element wrapping the 5 chapter navigation controls (first, previous, progress, next, last), using `display: contents` to preserve the parent `.header-row` flex layout. Each control SHALL carry a `data-chapter-number` attribute holding the `ChapterData.number` it navigates to or displays. These attributes SHALL be present only while `hasChapters` is true.

#### Scenario: Chapter navigation container is discoverable by plugins

- **WHEN** a story with chapters is loaded and rendered
- **THEN** `document.querySelector('[data-chapter-list]')` SHALL return the `<nav>` element wrapping the 5 chapter navigation controls (first, previous, progress, next, last)
- **AND** the attribute SHALL mark the navigation controls area, not a full chapter list or table of contents

#### Scenario: All 5 navigation elements have chapter numbers (non-sequential)

- **WHEN** the reader is on position 3 (index 2) of a story with chapters numbered `[29, 30, 31, 32, 33, 34, 35, 36, 37, 38]`
- **THEN** exactly 5 elements with `data-chapter-number` SHALL exist inside `[data-chapter-list]`
- **AND** the first button SHALL have `data-chapter-number="29"`
- **AND** the previous button SHALL have `data-chapter-number="30"`
- **AND** the progress indicator SHALL have `data-chapter-number="31"`
- **AND** the next button SHALL have `data-chapter-number="32"`
- **AND** the last button SHALL have `data-chapter-number="38"`

#### Scenario: No data attributes when no chapters exist

- **WHEN** no story or no chapters are loaded
- **THEN** `document.querySelector('[data-chapter-list]')` SHALL return `null`
- **AND** no `data-chapter-number` attributes SHALL exist in the DOM

#### Scenario: Boundary positions clamp to the nearest chapter

- **WHEN** the reader is on the first chapter of a story whose first chapter number is not `1` (e.g. `29`)
- **THEN** the previous button's `data-chapter-number` SHALL equal `chapters[0].number` (`"29"`)
- **AND** when the reader is on the last chapter, the next button's `data-chapter-number` SHALL equal `chapters[chapters.length - 1].number`

#### Scenario: Navigation wrapper does not disturb the header flex layout

- **WHEN** the `<nav data-chapter-list>` element is rendered inside the header
- **THEN** its computed `display` SHALL be `contents`
- **AND** the 5 navigation controls SHALL remain direct participants in the `.header-row` flex layout

#### Scenario: Data attributes update on chapter navigation

- **WHEN** the user navigates from position 3 to position 4 in a story with chapters `[29, 30, 31, 32, 33, ...]`
- **THEN** the progress indicator's `data-chapter-number` SHALL update to `"32"`
- **AND** the previous button's `data-chapter-number` SHALL update to `"31"`
- **AND** the next button's `data-chapter-number` SHALL update to `"33"`
