# prompt-editor-message-cards

## MODIFIED Requirements

### Requirement: Pre-save validity guard

In cards mode the editor SHALL disable the "儲存" button unless `cards.length >= 1`, at least one card has `role === "user"`, and every card has `body.trim().length > 0`, because the backend refuses a prompt without a user message and drops empty messages. Each blocking condition SHALL show its context-appropriate zh-TW tooltip on the disabled button. The guard SHALL NOT apply in raw-text fallback mode, where the backend re-validates on save and render.

#### Scenario: Empty cards array disables save

- **WHEN** the cards array is `[]` in cards mode
- **THEN** the "儲存" button SHALL be disabled with the zh-TW tooltip "請至少新增一則訊息"
- **AND** the empty case SHALL be detected as `cards.length === 0`

#### Scenario: No user-role card disables save

- **WHEN** the cards array contains one or more cards but none has `role === "user"`
- **THEN** the "儲存" button SHALL be disabled with the zh-TW tooltip "請至少包含一則使用者訊息（傳送者：使用者）"

#### Scenario: Empty-body card disables save

- **WHEN** the cards array contains a user-role card but at least one card has `body.trim() === ""`
- **THEN** the "儲存" button SHALL be disabled with the zh-TW tooltip "請填入所有訊息的內容"

#### Scenario: Cards array with user message and non-empty bodies permits save

- **WHEN** the cards array contains at least one `system` and one `user` card and every card body has non-whitespace content
- **THEN** the "儲存" button SHALL be enabled (subject to the normal `isDirty` and `isSaving` checks)

#### Scenario: Validity guard does not apply in raw-text fallback mode

- **WHEN** the editor is in raw-text fallback mode
- **THEN** the validity guard SHALL NOT disable the "儲存" button — the button's enablement is governed only by `isDirty`/`isSaving` and the standard non-empty-string check on the textarea
