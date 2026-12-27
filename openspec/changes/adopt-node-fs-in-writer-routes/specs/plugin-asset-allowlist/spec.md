# Spec Delta

## MODIFIED Requirements

### Requirement: Plugin asset allowlist enforcement on the wildcard `.js` route

The server SHALL expose `GET /plugins/:plugin/:path{.+\.js}` to serve plugin `.js` assets. A request SHALL be served only when its path appears in `PluginManager.getPluginAllowedJsFiles(name)`; every other request SHALL return `404`. The route SHALL be registered after `/plugins/_shared/*`, and SHALL reject, before normalization, any path containing a literal backslash. After the allowlist gate it SHALL enforce dotfile-segment rejection and raw plus symlink-resolved plugin-directory containment.

#### Scenario: Declared frontendModule is served

- **GIVEN** a plugin `acme` whose manifest has `frontendModule: "ui.js"` and the file exists on disk
- **WHEN** the SPA requests `GET /plugins/acme/ui.js` with a valid passphrase
- **THEN** the server SHALL respond `200` with `Content-Type: application/javascript`

#### Scenario: Declared frontendImports sibling is served

- **GIVEN** a plugin `acme` whose manifest has `frontendModule: "ui.js"` and `frontendImports: ["./lightbox.js"]`, and both files exist on disk
- **WHEN** the SPA requests `GET /plugins/acme/lightbox.js`
- **THEN** the server SHALL respond `200` with the file contents

#### Scenario: Undeclared on-disk `.js` is rejected

- **GIVEN** a plugin `acme` whose manifest declares only `frontendModule: "ui.js"`, **and** an additional file `dropped.js` physically exists inside the plugin directory
- **WHEN** any client requests `GET /plugins/acme/dropped.js`
- **THEN** the server SHALL respond `404` and SHALL NOT read the file from disk
- **AND** the allowlist comparison SHALL occur before any filesystem access (no `stat` / `realpath` call for rejected requests)

#### Scenario: Request with backslash is rejected outright

- **WHEN** a client requests `GET /plugins/acme/dir%5Chelper.js` (decoded path contains `\`)
- **THEN** the server SHALL respond `404` regardless of the allowlist contents or filesystem state
- **AND** this SHALL prevent a normalization-mismatch bypass where an allowlist entry stored in slash form (`dir/helper.js`) appears to match a request that resolves to a literal `dir\helper.js` filename on POSIX

#### Scenario: Dotfile segments are rejected

- **WHEN** a client requests `GET /plugins/acme/.env.js`
- **THEN** the server SHALL respond `404` even if a file with that name exists on disk

#### Scenario: Path that escapes the plugin directory is rejected

- **WHEN** a client requests `GET /plugins/acme/../../etc/passwd.js`
- **THEN** the server SHALL respond `404` and SHALL NOT read any file outside the plugin directory
- **AND** the containment check SHALL use raw `String.startsWith(pluginDir + SEP)` on the request path

#### Scenario: Symlink escaping the plugin directory is rejected

- **GIVEN** a declared asset path inside the plugin directory is a symlink whose `realpath()` resolves outside that directory
- **WHEN** a client requests that asset
- **THEN** the server SHALL respond `404`
- **AND** SHALL NOT serve content from the symlink target

#### Scenario: Unknown plugin name is rejected

- **WHEN** a client requests `GET /plugins/does-not-exist/anything.js`
- **THEN** the server SHALL respond `404` because `getPluginDir("does-not-exist")` returns `null`

#### Scenario: Shared plugin utility route takes precedence

- **GIVEN** the built-in `_shared` plugin utility directory contains `utils.js`
- **WHEN** the SPA requests `GET /plugins/_shared/utils.js`
- **THEN** the request SHALL be handled by the `_shared` route, not by the per-plugin wildcard allowlist route
- **AND** the response SHALL preserve the existing shared-module containment and `.js` checks
- **AND** it SHALL NOT be subjected to a per-plugin manifest allowlist, because no plugin named `_shared` exists
- **AND** a request to `/plugins/_shared/<file>` SHALL be handled by the shared route under its own containment and `.js` checks

#### Scenario: URL-encoded traversal is rejected before disk access

- **WHEN** a client requests `GET /plugins/acme/%2e%2e/%2e%2e/etc/passwd.js`
- **THEN** the server SHALL respond `404`
- **AND** the server SHALL NOT read any file outside the plugin directory
