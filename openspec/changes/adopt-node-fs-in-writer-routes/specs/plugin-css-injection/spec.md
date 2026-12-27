# Spec Delta

## MODIFIED Requirements

### Requirement: CSS file serving

The backend SHALL serve plugin CSS over HTTP at `/plugins/<name>/<path>` with `Content-Type: text/css`, where `<path>` is a relative CSS path declared in `frontendStyles`. On every request the handler SHALL re-validate containment via symlink-safe canonicalization (`realpath()`), matching the `_shared` route's security pattern. Non-`.css` files, unknown plugins, undeclared paths, and traversal attempts SHALL return HTTP 404.


#### Scenario: Request for a declared CSS file
- **WHEN** a client issues `GET /plugins/status-panel/styles.css` and the plugin `status-panel` declares `styles.css` in `frontendStyles`
- **THEN** the server SHALL respond with `200 OK`, `Content-Type: text/css`, and the file contents

#### Scenario: Path traversal attempt
- **WHEN** a client issues `GET /plugins/status-panel/../../secret.css`
- **THEN** the server SHALL respond with `404 Not Found` and SHALL NOT read any file outside the plugin directory

#### Scenario: Request for an undeclared file
- **WHEN** a client issues `GET /plugins/status-panel/extra.css` but the plugin manifest does not list `extra.css` in `frontendStyles`
- **THEN** the server SHALL respond with `404 Not Found`

#### Scenario: Request for a non-CSS file
- **WHEN** a client issues `GET /plugins/status-panel/script.js`
- **THEN** the server SHALL respond with `404 Not Found` because the route only serves `.css` assets

#### Scenario: Symlink escape attempt
- **WHEN** a CSS file path resolves via symlink to a location outside the plugin directory
- **THEN** the server SHALL respond with `404 Not Found`
