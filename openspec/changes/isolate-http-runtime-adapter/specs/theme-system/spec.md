# Spec Delta

## MODIFIED Requirements

### Requirement: Theme directory configuration

The server SHALL read a `THEME_DIR` environment variable. If unset, the value SHALL default to `./themes/`. Relative paths SHALL be resolved against the process working directory. The server SHALL discover theme files by scanning this directory non-recursively for files with the `.toml` extension at startup.

#### Scenario: Default theme directory when env var is unset
- **WHEN** the server starts without `THEME_DIR` set
- **THEN** the server SHALL load themes from `./themes/` resolved against the current working directory

#### Scenario: Custom theme directory when env var is set
- **WHEN** the server starts with `THEME_DIR=/etc/heart-reverie/themes` and the directory contains `default.toml`, `light.toml`, `dark.toml`
- **THEN** the server SHALL load all three themes from that directory

#### Scenario: Missing theme directory
- **WHEN** the server starts and `THEME_DIR` points to a nonexistent path
- **THEN** the server SHALL NOT crash; it SHALL log a warning and start with an empty theme index
