# Spec Delta

## MODIFIED Requirements

### Requirement: API endpoint

The server SHALL expose `POST /api/stories/:series/:name/preview-prompt` behind the passphrase check. The body SHALL contain `message` like the body of the chat endpoint, and MAY contain a `template` that replaces the stored one. The endpoint SHALL build the prompt with the same pipeline as the chat endpoint, including chapter context, plugin variables and `prompt-assembly` hooks, and SHALL return it without calling the LLM API.

#### Scenario: Preview prompt for a story with existing chapters
- **WHEN** a client sends `POST /api/stories/:series/:name/preview-prompt` with `{ "message": "Continue the story" }` and the story has existing chapters
- **THEN** the server SHALL return HTTP 200 with the messages that the chat endpoint would send, without calling the LLM API

#### Scenario: Preview prompt for a first-round story
- **WHEN** a client sends `POST /api/stories/:series/:name/preview-prompt` with `{ "message": "Begin" }` and the story has no chapters with content
- **THEN** the server SHALL return HTTP 200 with the rendered prompt where `isFirstRound` is `true` and `previous_context` has no entries

#### Scenario: Preview with missing story
- **WHEN** a client sends `POST /api/stories/:series/:name/preview-prompt` with a valid series and story name for which no directory exists
- **THEN** the server SHALL answer like for a story without chapters
- **AND** it SHALL NOT create the directory

#### Scenario: Template override
- **WHEN** the body contains the string `template`
- **THEN** the server SHALL render that template instead of the one at `PROMPT_FILE`

#### Scenario: Preview with missing message
- **WHEN** a client sends `POST /api/stories/:series/:name/preview-prompt` with the body `{}` or with an empty `message`
- **THEN** the server SHALL return HTTP 400 with Problem Details that say that a message is required

#### Scenario: Ordered messages at the transport boundary
- **WHEN** the same deterministic story snapshot, template, plugin settings and message are used for a preview and an ordinary send
- **THEN** preview roles and contents in order SHALL equal outbound Chat Completions `messages` or Responses `input`, with per-pattern strip flags respected and disabled prompt fragments excluded

#### Scenario: Mode-specific history
- **WHEN** an author compares an ordinary preview to a continue or resend for the same story
- **THEN** the preview SHALL keep ordinary history. Continue SHALL separate the last user message and append nonempty assistant prefill. Resend SHALL omit the replaced chapter and use the new input
