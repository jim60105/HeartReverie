## Purpose

Defines the browser security posture the reader SPA must ship: a strict Content-Security-Policy meta tag for production builds, plus the relaxed development variant that Vite hot-module replacement needs.

## Requirements

### Requirement: Content Security Policy
The system SHALL include a Content-Security-Policy meta tag that restricts `script-src` and `connect-src` to `'self'` plus the CDN origins still loaded at runtime, and `img-src` to `'self'`, `data:`, and `blob:`. The policy SHALL NOT include `'unsafe-eval'` (Tailwind CSS is compiled at build time via PostCSS) nor unsafe-inline scripts, except `'unsafe-inline'` styles that Vue scoped style injection needs.

#### Scenario: CSP blocks inline script injection
- **WHEN** an attacker injects `<script>alert(1)</script>` into rendered content
- **THEN** the browser blocks execution due to CSP `script-src` policy

#### Scenario: CSP does not include unsafe-eval
- **WHEN** the CSP meta tag is inspected
- **THEN** the `script-src` directive SHALL NOT contain `'unsafe-eval'` because Tailwind CSS is now compiled at build time via PostCSS, not evaluated at runtime

#### Scenario: CSP allows self-hosted bundled scripts
- **WHEN** the page loads Vite-bundled JavaScript from the same origin
- **THEN** the scripts SHALL load successfully because `'self'` is listed in `script-src`
- **AND** any runtime dependency still served from a CDN (e.g. DOMPurify or marked, if not bundled) SHALL load only because its origin is listed in `script-src` and `connect-src`, which also covers the origins needed for source maps and resource fetches

#### Scenario: Development mode CSP allows Vite HMR
- **WHEN** the application is running in development mode via `deno task dev:reader` (Vite dev server)
- **THEN** the CSP in the development `index.html` (`reader-src/index.html`) SHALL allow scripts from the Vite dev server origin and SHALL allow websocket connections (`ws:` / `wss:`) in `connect-src` for Hot Module Replacement. This MAY be implemented by having a different `<meta>` CSP tag in the development `reader-src/index.html` versus the production build output. The production `reader-dist/index.html` SHALL NOT include these relaxed dev-mode directives.

#### Scenario: Production CSP does not include dev-mode relaxations
- **WHEN** the production `reader-dist/index.html` CSP meta tag is inspected after `deno task build:reader`
- **THEN** the `script-src` SHALL NOT include the Vite dev server origin and `connect-src` SHALL NOT include `ws:` or `wss:` directives — only the strict `'self'` policy SHALL apply

#### Scenario: CSP blocks unpinned external scripts
- **WHEN** an attacker injects a `<script src="https://evil.com/malware.js">` tag
- **THEN** the browser SHALL refuse to load the script because the origin is not in the CSP `script-src` allowlist

#### Scenario: CSP allows plugin blob URL images
- **WHEN** a plugin fetches an image via an authenticated API call and creates a blob URL using `URL.createObjectURL()`
- **THEN** the browser SHALL allow the image to load because `blob:` is included in the CSP `img-src` directive
