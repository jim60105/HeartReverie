# Spec Delta

## MODIFIED Requirements

### Requirement: npm package imports replace CDN globals
The rendering pipeline SHALL import `marked` and `dompurify` as npm package dependencies managed by the project's `package.json`. The former CDN script tags for `marked` and `DOMPurify` SHALL be removed from `index.html`. TypeScript type definitions SHALL be available for both packages.

#### Scenario: marked imported as npm package
- **WHEN** the rendering pipeline is initialized
- **THEN** `marked` SHALL be imported via `import { marked } from 'marked'` (or equivalent) and no `window.marked` global SHALL be referenced

#### Scenario: DOMPurify imported as npm package
- **WHEN** the rendering pipeline sanitizes HTML
- **THEN** `DOMPurify` SHALL be imported via `import DOMPurify from 'dompurify'` (or equivalent) and no `window.DOMPurify` global SHALL be referenced
