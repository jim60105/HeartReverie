# Spec Delta

## MODIFIED Requirements

### Requirement: Read template with fallback

`GET /api/template` SHALL read the custom prompt file at `PROMPT_FILE` first. If the custom file does not exist, it SHALL fall back to `system.md` at `ROOT_DIR`. The response SHALL include a `source` field indicating `"custom"` or `"default"`.

#### Scenario: Custom file exists
- **WHEN** a client sends `GET /api/template` and the file at `PROMPT_FILE` exists
- **THEN** the server SHALL return `{ "content": "<file content>", "source": "custom" }`

#### Scenario: Custom file missing, fallback to system.md
- **WHEN** a client sends `GET /api/template` and no file exists at `PROMPT_FILE`
- **THEN** the server SHALL return `{ "content": "<system.md content>", "source": "default" }`

#### Scenario: Missing and unreadable are different
- **WHEN** the selected file raises a read error other than absence
- **THEN** preview and generation SHALL fail without calling the provider or switching templates; the editor SHALL report the read failure

#### Scenario: Empty override
- **WHEN** the selected custom file or explicit override contains no nonblank text
- **THEN** preview and generation SHALL return a template error without using default text, and the editor SHALL still allow correction of the custom file

### Requirement: Chat route uses server-side prompt

The chat route SHALL read the prompt template from the server-side file (`PROMPT_FILE` with `system.md` fallback) when no `template` body field is provided. The `template` body field SHALL remain supported as an override for backward compatibility but the frontend SHALL stop sending it for normal chat requests.

#### Scenario: Chat without template body uses server-side file
- **WHEN** a client sends `POST /api/stories/:series/:name/chat` without a `template` field in the body
- **THEN** the server SHALL use the prompt template read from `PROMPT_FILE` (or `system.md` fallback) for prompt rendering

#### Scenario: Chat with template body override
- **WHEN** a client sends `POST /api/stories/:series/:name/chat` with a `template` field in the body
- **THEN** the server SHALL use the provided template text (existing behavior preserved)

#### Scenario: Source of a preview
- **WHEN** an author previews an explicit draft or uses the stored template
- **THEN** the response SHALL identify `override`, `custom` or `default` according to the source actually selected, including when the configured file was missing

#### Scenario: Selected default changes during assembly
- **WHEN** the selected default is replaced on disk between selection and rendering
- **THEN** that request SHALL render the already selected content and report its matching source
