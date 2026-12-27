# Spec Delta

## MODIFIED Requirements

### Requirement: Paragraph-addressed atomic splice

The route SHALL resolve insertions against a chapter snapshot read inside the per-story generation lock, using the canonical paragraph model from `numbered-paragraph-variable`: for `insertAfterParagraph` `K` with `count` numbered paragraphs, `1..count` splices the text immediately after paragraph `K`, and `0` splices at the top before paragraph 1. The final content SHALL be written atomically via `atomicWriteChapter` (write-to-temp + `rename`), so readers never observe a partial overwrite.

#### Scenario: insert after a middle paragraph

- **WHEN** the latest chapter has 4 numbered paragraphs and an insertion targets `insertAfterParagraph: 2`
- **THEN** the spliced `text` SHALL appear between paragraph 2 and paragraph 3 as its own paragraph block
- **AND** paragraphs 1, 3, and 4 SHALL retain their original text
- **AND** the general rule SHALL be: for `K` in `1..count` the `text` is spliced immediately after paragraph `K` (between paragraph `K` and paragraph `K+1`)

#### Scenario: insert at the top of the chapter

- **WHEN** an insertion targets `insertAfterParagraph: 0`
- **THEN** the spliced `text` SHALL appear before the original (visible) paragraph 1
- **AND** `K === 0` SHALL resolve to the raw start offset of the first visible paragraph, not necessarily byte 0

#### Scenario: out-of-range index aborts the whole run

- **WHEN** the latest chapter has 4 numbered paragraphs and any insertion targets `insertAfterParagraph: 9`
- **THEN** the route SHALL respond HTTP 422 `plugin-action:insert-paragraph-out-of-range`
- **AND** no insertion (including in-range entries in the same envelope) SHALL be written
- **AND** the chapter file SHALL remain byte-for-byte unchanged

#### Scenario: atomic swap visible to readers

- **WHEN** an insert run completes successfully and a concurrent reader reads the chapter file at the same moment
- **THEN** the reader SHALL observe either the full pre-insert content or the full post-insert content, never a partial overwrite

#### Scenario: abort preserves the original chapter

- **WHEN** the client cancels an insert run while the LLM stream is still flowing
- **THEN** the route SHALL NOT call `atomicWriteChapter`, the chapter file SHALL remain byte-for-byte identical to its pre-request content, SHALL emit `plugin-action:aborted` over WebSocket if connected, SHALL NOT dispatch `post-response`, and SHALL release the generation lock
- **AND** any error before the atomic rename SHALL likewise leave the chapter byte-for-byte unchanged and dispatch no `post-response`
