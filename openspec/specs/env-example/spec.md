# Environment Example

## Purpose

Documents all environment variables recognized by the application via a `.env.example` file at the repository root, enabling new contributors to quickly set up their local environment.

## Requirements

### Requirement: Environment variable documentation file

The project SHALL provide a `.env.example` file at the repository root documenting every environment variable recognized by the application, each entry carrying a comment describing its purpose and, where applicable, its default value. The file SHALL contain only placeholder values, never real secrets or credentials, and SHALL NOT document `HTTP_ONLY`, `CERT_FILE`, `KEY_FILE`, `BACKGROUND_IMAGE`, or a removed `LLM_API_URL` entry.

#### Scenario: Every entry is commented with purpose and default
- **WHEN** a contributor inspects any variable entry in `.env.example`
- **THEN** it SHALL be preceded by a comment describing the variable's purpose and, where the application has a default, that default value

#### Scenario: New contributor setup
- **WHEN** a contributor clones the repository and copies `.env.example` to `.env`
- **THEN** the file SHALL contain entries for all recognized variables: `LLM_API_KEY`, `LLM_MODEL`, `LLM_API_BASE_URL`, `LLM_API_MODE`, `LLM_TEMPERATURE`, `LLM_FREQUENCY_PENALTY`, `LLM_PRESENCE_PENALTY`, `LLM_TOP_K`, `LLM_TOP_P`, `LLM_REPETITION_PENALTY`, `LLM_MIN_P`, `LLM_TOP_A`, `LLM_MAX_COMPLETION_TOKENS`, `LLM_REASONING_ENABLED`, `LLM_REASONING_EFFORT`, `LLM_REASONING_OMIT`, `PORT`, `PASSPHRASE`, `HEARTREVERIE_READER_ONLY`, `PLAYGROUND_DIR`, `READER_DIR`, `PLUGIN_DIR`, `PROMPT_FILE`, `THEME_DIR`, `LOG_LEVEL`, `LOG_FILE`, `LLM_LOG_FILE`

#### Scenario: Placeholder values for secrets
- **WHEN** the `.env.example` file contains entries for secret variables (e.g., `LLM_API_KEY`, `PASSPHRASE`)
- **THEN** those entries SHALL use obvious placeholder values (e.g., `your-api-key-here`) and SHALL NOT contain real credentials

#### Scenario: LLM_API_KEY documented as optional
- **WHEN** a contributor inspects the `.env.example` file
- **THEN** the `LLM_API_KEY` entry SHALL be annotated as optional — required only for cloud LLM providers, and omittable for keyless local or private providers (e.g. Ollama, vLLM, LM Studio)

#### Scenario: Default values documented
- **WHEN** a variable has a default value in the application code
- **THEN** the `.env.example` entry SHALL show that default value commented out or as the assigned value, with a comment indicating it is the default

#### Scenario: PROMPT_FILE documented
- **WHEN** a contributor inspects the `.env.example` file
- **THEN** the `PROMPT_FILE` entry SHALL describe it as the path to the custom prompt template file, with the default value `playground/_prompts/system.md` shown as a comment

#### Scenario: LLM_MODEL default reflects deepseek-v4-pro
- **WHEN** a contributor inspects the `.env.example` file
- **THEN** the `LLM_MODEL` entry SHALL document the default value as `deepseek/deepseek-v4-pro`

#### Scenario: LLM_MAX_COMPLETION_TOKENS documented as optional with no default
- **WHEN** a contributor inspects the `.env.example` file
- **THEN** the `LLM_MAX_COMPLETION_TOKENS` entry SHALL describe it as an OPTIONAL upper bound (positive integer) on tokens generated per chat turn (mapped to the upstream `max_completion_tokens` request body field), AND SHALL state explicitly that when unset / empty / whitespace-only the application sends NO `max_completion_tokens` field upstream and lets the provider apply its own default (i.e. there is no application-level limit)
- **AND** the file SHALL contain a present, commented-out example line of the exact form `# LLM_MAX_COMPLETION_TOKENS=` (or `# LLM_MAX_COMPLETION_TOKENS=8192` shown as a sample cap), so the variable is discoverable yet copying `.env.example` to `.env` without edits results in the "no limit" behaviour
- **AND** the entry SHALL NOT show `4096` (or any other number) as "the default value" — any numeric value mentioned in the comment SHALL be presented as an example of a possible cap, not as the default

#### Scenario: LLM_REASONING_EFFORT default reflects medium
- **WHEN** a contributor inspects the `.env.example` file
- **THEN** the `LLM_REASONING_EFFORT` entry SHALL document the default value as `medium` and SHALL list the accepted values `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`

#### Scenario: PORT default reflects 8080

- **WHEN** a contributor inspects the `.env.example` file
- **THEN** the `PORT` entry SHALL document the default value as `8080` (the application now always listens on plain HTTP)

#### Scenario: HTTP_ONLY / CERT_FILE / KEY_FILE / BACKGROUND_IMAGE are absent

- **WHEN** a contributor inspects the `.env.example` file
- **THEN** the file SHALL NOT contain entries for `HTTP_ONLY`, `CERT_FILE`, `KEY_FILE`, `BACKGROUND_IMAGE`, or an `LLM_API_URL=` entry for the removed `LLM_API_URL` (these variables are no longer recognised by the application)

#### Scenario: THEME_DIR documented

- **WHEN** a contributor inspects the `.env.example` file
- **THEN** the `THEME_DIR` entry SHALL describe it as the directory containing TOML theme files served by the theme system, with the default value `./themes/` shown as a comment
