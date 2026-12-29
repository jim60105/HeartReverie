## MODIFIED Requirements

### Requirement: LLM request logging

The system SHALL log the complete list of messages before sending it to the LLM API. The log entry SHALL include every message with its role and text, the model, the sampling and reasoning parameters under their names in the configuration (such as `frequencyPenalty` and `topK`), the correlation ID, and the series and the name of the story.

#### Scenario: Full request logged on chat execution
- **WHEN** a chat request is executed via `executeChat()`
- **THEN** the LLM interaction logger SHALL write an entry with `data.type` = `"request"`, `data.messages` containing the rendered messages in full, `data.model`, and `data.parameters` containing all other LLM parameters

#### Scenario: Request logged before streaming begins
- **WHEN** the LLM API fetch is initiated
- **THEN** the request log entry SHALL be written before the streaming response is read, so that failed requests still have their prompt recorded

### Requirement: LLM log initialization

The LLM interaction logger SHALL be initialized during server startup alongside the general audit logger. The `initLogger()` function SHALL accept an optional `llmFilePath` (or read `LLM_LOG_FILE` from environment). If initialization fails (e.g., permission error), the system SHALL log a warning and disable LLM file logging without preventing server startup.

#### Scenario: LLM logger initialized at startup
- **WHEN** `initLogger()` is called during server startup
- **THEN** the LLM log file handler SHALL be opened and ready to accept entries

#### Scenario: LLM logger initialization failure
- **WHEN** the LLM log file path is not writable (permission denied)
- **THEN** the system SHALL log a warning to the console and disable LLM file logging without crashing
