# Prompt editor

## MODIFIED Requirements

### Requirement: Live preview integration

Changes made in the prompt editor SHALL be previewable using the prompt preview endpoint. The editor SHALL provide a "Preview" action that, in cards mode, runs `serializeMessageCards(cards)` to produce a Vento source string and sends that string to `POST /api/stories/:series/:name/preview-prompt` (via the `template` body field). In raw-text fallback mode, it SHALL send the text of the textarea. The result SHALL appear in the preview panel, and the preview SHALL NOT save the template.

#### Scenario: Preview edited template from cards

- **WHEN** the user clicks "Preview" in the editor while in cards mode
- **THEN** the component SHALL serialise the current cards via `serializeMessageCards(cards)`, send the resulting string as `template` to the preview endpoint, and display the rendered prompt in the preview panel
- **AND** it SHALL do so also with unsaved edits, and SHALL NOT send a request that saves them

#### Scenario: Preview edited template from raw-text fallback

- **WHEN** the user clicks "Preview" in the editor while in raw-text fallback mode
- **THEN** the component SHALL send the current textarea content as `template` to the preview endpoint and display the rendered prompt in the preview panel

#### Scenario: Preview with custom message
- **WHEN** the user has typed a message in the chat input and triggers preview from the editor
- **THEN** the preview SHALL render the prompt using that message as `user_input`
