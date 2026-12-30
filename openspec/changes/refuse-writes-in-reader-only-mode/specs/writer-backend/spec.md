# Spec delta: writer-backend

## ADDED Requirements

### Requirement: Reader-only mode refuses every change

While `HEARTREVERIE_READER_ONLY` is `1`, one guard SHALL answer every HTTP request that passes the passphrase check with 403 and a Problem Details body of the type `reader-only`, unless its method is `GET` or `HEAD` or it is a check: `POST /api/templates/lint`, `POST /api/templates/preview` and `POST /api/stories/:series/:name/preview-prompt`. It SHALL cover the routes of plugins, but not the settings routes of the core, which answer 404. With any other value, it SHALL refuse nothing.

#### Scenario: Core route that writes or generates
- **WHEN** a client sends `PUT`, `POST` or `DELETE` to any route of the core that is neither a settings route of a plugin nor one of the three checks, in reader-only mode
- **THEN** the server SHALL answer 403 with the type `reader-only`, and no file SHALL change

#### Scenario: Route of a plugin
- **WHEN** a plugin has registered a `POST` or `DELETE` route, below its base path or outside of it, and a client requests it in reader-only mode
- **THEN** the server SHALL answer 403 without calling the handler of the plugin

#### Scenario: Reading and checking
- **WHEN** a client lists stories, reads or exports a story, or verifies the passphrase, or sends one of the three checks
- **THEN** the server SHALL answer as it does without the variable

#### Scenario: Settings of plugins
- **WHEN** a client requests a settings route of the core below `/api/plugins/:name/` in reader-only mode
- **THEN** the server SHALL answer 404

#### Scenario: Missing passphrase
- **WHEN** a request below `/api/` that the guard would refuse has no passphrase, and its path is not `/api/ws`, which the passphrase check lets through
- **THEN** the server SHALL answer 401
