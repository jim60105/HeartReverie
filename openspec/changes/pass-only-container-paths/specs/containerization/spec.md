# containerization

## MODIFIED Requirements

### Requirement: Helper script keeps the settings of the container

`scripts/podman-build-run.sh` SHALL pass `.env` to the container and SHALL then set `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` to the port and the directories that exist inside the container. It SHALL replace an absolute path of the host in `THEME_DIR`, `PROMPT_FILE`, `LOG_FILE` or `LLM_LOG_FILE` with the default path of the container and SHALL print a notice about it that does not contain the replaced path. A path below `/app/` or `/dev/` also exists in the container and does not count as a path of the host.

#### Scenario: Host paths in `.env`
- **WHEN** the script starts the container
- **THEN** the arguments of `podman run` SHALL set `PORT`, `PLAYGROUND_DIR`, `READER_DIR` and `PLUGIN_DIR` after `--env-file`
- **AND** the values SHALL match the published port and the mounted directories

#### Scenario: Absolute path for a theme, prompt or log
- **WHEN** `.env` contains `THEME_DIR=/home/user/themes`
- **THEN** the arguments of `podman run` SHALL contain `THEME_DIR=/app/themes` after `--env-file`, and the output SHALL name the variable

#### Scenario: Paths that exist in the container
- **WHEN** `.env` contains `PROMPT_FILE=playground/_prompts/night.md` or a path below `/app/` or `/dev/`
- **THEN** the script SHALL NOT set this variable, so that the value of `.env` reaches the server
