# Plugin Panel Slot

## Purpose

Provides a shared, always-present DOM mount point for plugin floating panels, layered between content and modal tiers with pass-through pointer events.

## Requirements

### Requirement: Plugin panel slot container

`MainLayout.vue` SHALL render a `<div id="plugin-panel-slot">` element as a direct child of the `.main-layout` root, positioned after the `<main>` element, as a shared mount point for plugin floating panels. The container SHALL be fixed and viewport-covering, SHALL not intercept pointer events on underlying content while its direct children remain interactive, and SHALL always be present in the DOM (never conditionally rendered) so plugins can mount into it at any time after the SPA boots.

#### Scenario: Plugin panel slot styling

- **WHEN** `MainLayout` is rendered
- **THEN** the container SHALL use `position: fixed` with `inset: 0` (covering the full viewport)
- **AND** these SHALL be the container's CSS properties
- **AND** it SHALL use `z-index: 100`, which is above content areas (z-index 10–20) and below modal-tier elements (`LoreEditor` at 1000, `ToastContainer`/`PassphraseGate` at 9999)
- **AND** the container itself SHALL use `pointer-events: none`
- **AND** its direct children (`#plugin-panel-slot > *`) SHALL use `pointer-events: auto`

#### Scenario: Plugin panel slot exists in the DOM

- **WHEN** `MainLayout` is rendered after authentication
- **THEN** `document.getElementById('plugin-panel-slot')` SHALL return the container element

#### Scenario: Plugin panel slot does not block content interaction

- **WHEN** the plugin panel slot is empty (no plugin panels mounted)
- **THEN** clicks on the chapter content, sidebar, header, and chat input SHALL pass through to those elements without interception

#### Scenario: Plugin panels inside the slot are interactive

- **WHEN** a plugin appends a `<div>` child element into `#plugin-panel-slot`
- **THEN** the child element SHALL receive pointer events (clicks, hover) normally

#### Scenario: Plugin panels render above content but below modals

- **WHEN** a plugin panel is mounted in `#plugin-panel-slot` and the `PassphraseGate` overlay or `ToastContainer` is also visible
- **THEN** the plugin panel SHALL appear below `PassphraseGate` (z-index 9999) and `ToastContainer` (z-index 9999)
- **AND** the plugin panel SHALL appear above `AppHeader` (z-index 10) and `StorySelector` (z-index 20)
