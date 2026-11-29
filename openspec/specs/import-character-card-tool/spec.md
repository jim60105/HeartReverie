# Import Character Card Tool

## Purpose

`/tools/import-character-card` page that imports SillyTavern PNG character cards (ccv3 → chara fallback) into a series-scoped lore file, with an editable preview form and optional bundled world_info import.

## Requirements

### Requirement: Import page route and structure

The application SHALL provide an `ImportCharacterCardPage.vue` at `/tools/import-character-card` with file-selector, editable-form, and import-action regions as the scenarios detail, the editable form staying hidden until a card parses successfully. World_info name and filename inputs SHALL prefill from the parsed card, with the filename auto-deriving until the user edits it.

#### Scenario: Page is reachable through the tools registry
- **WHEN** the user clicks "ST 角色卡轉換工具" in the header tools dropdown or the tools sidebar
- **THEN** the router SHALL navigate to `/tools/import-character-card` and `ImportCharacterCardPage.vue` SHALL render

#### Scenario: Editable form is hidden before a card is loaded
- **WHEN** the page loads with no file selected
- **THEN** only the 檔案選擇 fieldset SHALL be visible and active; the 角色資料, 故事位置, and 世界篇章 fieldsets SHALL be hidden

#### Scenario: Route registration and page regions

- **WHEN** the page module is registered
- **THEN** it SHALL mount at `/tools/import-character-card` under route name `tools-import-character-card` via `toolsChildren`
- **AND** the page SHALL render, in vertical order, the **檔案選擇** fieldset (drop-zone plus `<input type="file" accept="image/png">`), the **故事位置** fieldset (series and story name inputs), the **角色資料** fieldset (角色檔案名稱 at its top, then tags, name, description, personality, scenario, first message, example messages, creator notes, system prompt, post-history instructions, alternate greetings), the **世界篇章** fieldset (世界篇章檔案名稱, 世界篇章名稱, collapsible book entries), and an action region with the 匯入 button and status output
- **AND** fieldsets SHALL use `<fieldset class="group">` with `<legend>` headers matching QuickAddPage styling

#### Scenario: Series and story pickers accept existing or new pairs

- **WHEN** the user edits the series or story name inputs
- **THEN** they SHALL follow the same UX semantics as `StorySelector.vue`, allowing either selecting an existing pair or typing a new pair
- **AND** the page SHALL track the chosen target as its `series/story` pair for the import flow

#### Scenario: World_info inputs prefill from the parsed card

- **WHEN** a card parses with `bookName` `"悠奈"`
- **THEN** the 世界篇章名稱 input SHALL prefill with `"悠奈"` and the 世界篇章檔案名稱 input SHALL derive `"悠奈.md"` via the same CJK-preserving slug logic, falling back to `world_info.md` when derivation yields empty

#### Scenario: World_info filename auto-derives until edited

- **WHEN** the user has not manually edited 世界篇章檔案名稱 and changes 世界篇章名稱
- **THEN** the filename SHALL re-derive automatically; once the user edits the filename, auto-derivation SHALL stop until the next card parse resets the form

### Requirement: PNG character card parsing

The page SHALL parse the selected PNG client-side via `parseCharacterCard(file: File): Promise<ParsedCharacterCard>` on every file pick, rejecting oversized, non-PNG, truncated, or unparsable cards with the errors the scenarios specify and otherwise normalising the preferred `ccv3`/`chara` JSON into `ParsedCharacterCard`. Success SHALL hydrate the form; failure SHALL show the thrown message inline above the file selector without clearing prior form state.

#### Scenario: V3 card is preferred over V2 when both chunks are present
- **WHEN** the file contains both a `ccv3` chunk and a `chara` chunk and both decode successfully
- **THEN** the form SHALL hydrate from the `ccv3` JSON and SHALL ignore the `chara` JSON

#### Scenario: V2-only card hydrates from chara
- **WHEN** the file contains only a `chara` chunk
- **THEN** the form SHALL hydrate from the `chara` JSON

#### Scenario: V3-only card hydrates from ccv3
- **WHEN** the file contains only a `ccv3` chunk
- **THEN** the form SHALL hydrate from the `ccv3` JSON

#### Scenario: Missing both chunks surfaces an error
- **WHEN** the file is a valid PNG that contains neither a `ccv3` nor a `chara` `tEXt` chunk
- **THEN** the page SHALL display "No SillyTavern character data found" inline above the file selector and SHALL keep the editable form hidden

#### Scenario: Non-PNG file is rejected
- **WHEN** the user selects a file whose first 8 bytes are not the PNG signature
- **THEN** the page SHALL display "Not a PNG file" inline and SHALL NOT attempt to walk chunks

#### Scenario: Oversized file is rejected before parsing
- **WHEN** the user selects a file larger than 16 MiB
- **THEN** the page SHALL display "檔案過大（>16 MiB）" inline, SHALL NOT call `arrayBuffer()`, and SHALL keep the editable form hidden

#### Scenario: Truncated PNG is rejected
- **WHEN** the user selects a PNG whose final `tEXt` chunk header declares a length extending past the end of the file
- **THEN** the page SHALL display "PNG 區塊不完整" inline and SHALL NOT hydrate the editable form

#### Scenario: character_book over the safety cap is rejected
- **WHEN** the parsed JSON's `data.character_book.entries` contains more than 1000 items
- **THEN** the page SHALL display "character_book.entries 超過 1000 筆，無法匯入" inline and SHALL keep the editable form hidden

#### Scenario: Malformed base64 in chara is treated as missing
- **WHEN** the `chara` chunk contains text that is not valid base64 and no `ccv3` chunk is present
- **THEN** the page SHALL display "No SillyTavern character data found"

#### Scenario: Malformed JSON in ccv3 falls back to chara
- **WHEN** the `ccv3` chunk decodes from base64 but the result is not valid JSON, AND a `chara` chunk decodes and parses successfully
- **THEN** the form SHALL hydrate from the `chara` JSON

#### Scenario: character_book entries become bookEntries
- **WHEN** the source JSON's `data.character_book.entries` array contains three entries whose `comment` fields are "Alice", "   ", and "Charlie" and whose `name` fields are "", "Bob-via-name", and ""
- **THEN** the parsed `bookEntries` array SHALL contain three objects with `name` values of "Alice" (from comment), "Bob-via-name" (from name, because comment is whitespace-only), and "Charlie" (from comment)

#### Scenario: bookName is extracted from character_book.name
- **WHEN** `data.character_book.name` is `"悠奈"`
- **THEN** `ParsedCharacterCard.bookName` SHALL be `"悠奈"`

#### Scenario: Entry with empty comment falls back to name field
- **WHEN** an entry has `comment: ""` and `name: "Fallback Name"` and `keys: ["k1"]`
- **THEN** its parsed `bookEntries[].name` SHALL be "Fallback Name"

#### Scenario: Entry with whitespace-only comment and name falls back to first non-empty key
- **WHEN** an entry has `comment: "  "`, `name: ""`, and `keys: ["", "second"]`
- **THEN** its parsed `bookEntries[].name` SHALL be "second" (first non-empty key after trim)

#### Scenario: Entry with all empty fields yields empty name
- **WHEN** an entry has `comment: ""`, `name: ""`, and `keys: []`
- **THEN** its parsed `bookEntries[].name` SHALL be `""`

#### Scenario: Parse pipeline order and chunk walking

- **WHEN** `parseCharacterCard(file)` runs
- **THEN** it SHALL reject files larger than `16 * 1024 * 1024` bytes before calling `await file.arrayBuffer()`, then verify the 8-byte signature `89 50 4E 47 0D 0A 1A 0A`
- **AND** it SHALL walk chunks (`length(4) | type(4) | data | crc(4)`) until `IEND`, collecting each `tEXt` pair's keyword (bytes before the first `0x00`) and text (bytes after)
- **AND** if a chunk's declared length plus its 12-byte framing would extend past the buffer, it SHALL throw `Error("PNG 區塊不完整")` instead of returning partial results
- **AND** it SHALL prefer a parsable `ccv3` pair, else a parsable `chara` pair, else throw `Error("No SillyTavern character data found")`
- **AND** over-cap files SHALL throw `Error("檔案過大（>16 MiB）")` before reading them into an `ArrayBuffer`
- **AND** the `tEXt` chunks SHALL be collected as `(keyword, text)` pairs

#### Scenario: Normalised ParsedCharacterCard shape

- **WHEN** a parsable TavernCardV2/V3 JSON is chosen
- **THEN** the result SHALL carry `name`, `description`, `personality`, `scenario`, `firstMes`, `mesExample`, `creatorNotes`, `systemPrompt`, `postHistoryInstructions`, `alternateGreetings` and `tags` string arrays, `creator`, `characterVersion`, `bookName` (from `data.character_book.name` when present and non-empty after trim, else `""`), and `bookEntries` (from `data.character_book.entries[]`, else an empty array)
- **AND** missing fields SHALL become empty strings or empty arrays
- **AND** each `bookEntries` element SHALL be `{ name: string, keys: string[], content: string }`
- **AND** the TypeScript interfaces SHALL include:
```ts
interface CharacterBookEntry {
  comment?: string;   // display name in SillyTavern cards
  name?: string;
  keys?: string[];
  content?: string;
}

interface ParsedCharacterCard {
  // ... existing fields ...
  bookName: string;   // from character_book.name
  bookEntries: ParsedBookEntry[];
}
```

#### Scenario: bookEntries name fallback chain

- **WHEN** an entry is normalised
- **THEN** its name SHALL be the trimmed `entry.comment` when non-empty, else trimmed `entry.name` when non-empty, else the first non-empty-after-trim element of `entry.keys`, else `""`
- **AND** the chain's final alternative SHALL be `- Empty string`

#### Scenario: Entries inside the cap are preserved

- **WHEN** `data.character_book.entries.length` is at most 1000
- **THEN** all entries SHALL be preserved without display-only truncation

#### Scenario: Parse runs on every pick and failure keeps prior state

- **WHEN** the user picks a new file by drag-drop or file input
- **THEN** `parseCharacterCard(file)` SHALL run, success SHALL hydrate the form, and failure SHALL display the error inline above the file selector without clearing any previously shown form state

### Requirement: Editable form bound to parsed shape

The page SHALL render a textarea per scalar character field, a textarea per `alternateGreetings` element, and a collapsible block per `bookEntries` item with name, comma-separated keys, and body controls, all `v-model`-bound to a writable form state hydrated from the parser output. The user SHALL be able to edit, add, or delete `alternateGreetings` and `bookEntries` items before clicking 匯入.

#### Scenario: Editable form controls cover every parsed field

- **WHEN** the form renders after a successful parse
- **THEN** there SHALL be one textarea each for `name`, `description`, `personality`, `scenario`, `firstMes`, `mesExample`, `creatorNotes`, `systemPrompt`, and `postHistoryInstructions`
- **AND** one textarea per `alternateGreetings` element
- **AND** one collapsible block per `bookEntries` element containing a name input, a comma-separated keys input, and a body textarea

#### Scenario: Alternate greetings and book entries can be added, edited, or deleted

- **WHEN** the user adds, edits, or deletes an `alternateGreetings` or `bookEntries` item
- **THEN** the form state and rendered controls SHALL reflect the change before 匯入

#### Scenario: Edits persist into form state
- **WHEN** the user types into any textarea after parsing
- **THEN** the corresponding form state field SHALL reflect the user's input, and re-reading the textarea's value SHALL return the edited string

#### Scenario: Edits do not mutate the parsed source
- **WHEN** the user edits a textarea
- **THEN** the original `ParsedCharacterCard` returned by `parseCharacterCard` SHALL remain unchanged (the form SHALL operate on a deep copy of the parsed shape)

#### Scenario: Deleting a book entry removes it from the form
- **WHEN** the user clicks the delete control on a `bookEntries` item
- **THEN** that item SHALL be removed from the form state and the corresponding collapsible block SHALL no longer render

### Requirement: Import writes the edited form state

The 匯入 button SHALL read the current form state (not the original parsed card) and run the scenario-defined sequence, stopping at the first failure: validate names/filenames, sanitise tags, run collision preflight, `POST /api/stories/:seriesName/:storyName/init`, then series-scope character and, when `bookEntries` is non-empty, world_info lore PUTs. Bodies SHALL carry only the documented frontmatter and markdown, omitting fields empty after trim. Success SHALL navigate to the story route.


#### Scenario: Edited textarea content is what gets written
- **WHEN** the user parses a card whose `description` is "original" then edits the description textarea to "edited" and clicks 匯入
- **THEN** the character lore PUT body's `content` field SHALL contain the section `## Description\nedited` and SHALL NOT contain the substring `original` (unless the user kept it elsewhere)

#### Scenario: No book entries means no world_info PUT
- **WHEN** the user imports a card whose `bookEntries` is empty (after any edits) and clicks 匯入
- **THEN** the page SHALL issue exactly one story-init POST and one character lore PUT, and SHALL NOT issue a world_info PUT

#### Scenario: With book entries, world_info PUT contains all entries
- **WHEN** the user imports a card whose `bookEntries` has two entries: `(name="Alice", keys=["alice","a"], content="Alice description")` and `(name="Bob", keys=[], content="Bob description")`
- **THEN** the world_info PUT URL SHALL be `/api/lore/series/:seriesName/<worldInfoFilename>`, and the body's `content` SHALL contain `## Alice\n**Keys:** alice, a\n\nAlice description` for the first entry and `## Bob\nBob description` for the second entry (no Keys line because keys is empty)

#### Scenario: Character file PUT uses series scope with character subdirectory
- **WHEN** the user clicks 匯入 with seriesName "MyCharacters" and characterFilename "hero.md"
- **THEN** the character PUT SHALL go to `PUT /api/lore/series/MyCharacters/character/hero.md`

#### Scenario: Empty scalar fields are omitted from the markdown
- **WHEN** the user clears the `systemPrompt` textarea before importing
- **THEN** the character lore PUT body's `content` SHALL NOT contain a `## System Prompt` heading

#### Scenario: Validation failure issues no network calls
- **WHEN** the user leaves the series name empty and clicks 匯入
- **THEN** the page SHALL display the validation error inline, SHALL NOT issue any POST or PUT, and SHALL keep the form state intact for the user to correct

#### Scenario: Tags only included when non-empty
- **WHEN** the sanitised tags array is empty (length 0)
- **THEN** the character lore PUT body's `frontmatter` SHALL NOT contain a `tags` key

#### Scenario: Frontmatter never contains the display name
- **WHEN** the form issues either lore PUT
- **THEN** the JSON body's `frontmatter` object SHALL NOT contain a `name` key, and the display name SHALL appear instead as the first H1 of the body content

#### Scenario: Lore PUT URL does not contain a _lore segment
- **WHEN** the form issues either lore PUT
- **THEN** the request URL SHALL NOT contain the substring `/_lore/` anywhere in its pathname

#### Scenario: Import call sequence and auth headers

- **WHEN** the user clicks 匯入 with a valid form
- **THEN** the page SHALL issue the calls in order — validate, tag sanitisation, collision preflight, `POST /api/stories/:seriesName/:storyName/init`, character lore PUT, optional world_info lore PUT — attaching `useAuth().getAuthHeaders()` to every request and stopping at the first failure
- **AND** all lore PUT URLs SHALL be series-scope (`/api/lore/series/...`), since the backend prepends `_lore/` internally; no `_lore` segment SHALL appear client-side
- **AND** including `_lore` client-side would write to a duplicated `_lore/_lore/` directory

#### Scenario: Story init is idempotent and notices an existing folder

- **WHEN** `POST /api/stories/:seriesName/:storyName/init` returns 200 (existing folder) or 201 (created)
- **THEN** both SHALL be treated as success, and a 200 SHALL surface the non-blocking notice "已沿用現有故事資料夾"

#### Scenario: Character lore PUT body layout

- **WHEN** the character lore PUT is issued for a populated form
- **THEN** `frontmatter` SHALL be `{ enabled: true, priority: 0 }` plus `tags` only when the sanitised tag array is non-empty, and SHALL NOT contain a `name` key (the backend `writer/routes/lore.ts` validator accepts only `tags`/`priority`/`enabled` and silently drops others, so the display name lives in the body H1)
- **AND** `content` SHALL begin with `# <form.name>` (omitted when the trimmed name is empty) followed by a blank line and sections joined by `\n\n`, skipping empty-after-trim sources, in order: `## Description`, `## Personality`, `## Scenario`, `## First Message`, `## Example Messages`, `## System Prompt`, `## Post-History Instructions`, `## Alternate Greetings` (one `- <greeting>` bullet per non-empty entry), `## Creator Notes`
- **AND** the section sources SHALL be `## Description\n<form.description>`, `## Personality\n<form.personality>`, `## Scenario\n<form.scenario>`, `## First Message\n<form.firstMes>`, `## Example Messages\n<form.mesExample>`, `## System Prompt\n<form.systemPrompt>`, `## Post-History Instructions\n<form.postHistoryInstructions>`, and `## Creator Notes\n<form.creatorNotes>`
- **AND** the 匯入 flow SHALL issue `PUT /api/lore/series/:seriesName/character/<characterFilename>` with frontmatter carrying `tags: <sanitisedTags>` only when `sanitisedTags.length > 0`
- **AND** the greeting bullets SHALL be emitted for each non-empty entry of `form.alternateGreetings`

#### Scenario: Lore path construction and basename validation

- **WHEN** a lore PUT URL is built for series `MyCharacters` and character filename `hero.md`
- **THEN** it SHALL be `/api/lore/series/MyCharacters/character/hero.md`, encoding each path segment individually as `/api/lore/series/${encodeURIComponent(series)}/character/${encodeURIComponent(characterFilename)}` with the slash between `character` and the filename kept literal
- **AND** `validateLoreFilename` SHALL validate only the basename (`hero.md`), never the `character/` prefix
- **AND** the scoped route SHALL read `/api/lore/series/:seriesName/character/<characterFilename>`, so the `seriesName/character/` portion is a literal path prefix

#### Scenario: World_info lore PUT body layout

- **WHEN** `bookEntries` is non-empty
- **THEN** the world_info PUT SHALL target `/api/lore/series/:seriesName/<worldInfoFilename>` with `frontmatter` `{ enabled: true, priority: 0 }` and no `name` key
- **AND** `content` SHALL begin with `# <form.worldInfoName>` (omitted when empty), followed by one `\n\n`-separated section per entry: `## <entry.name>\n**Keys:** <keys joined by ", ">\n\n<entry.content>` when filtered keys are non-empty, else `## <entry.name>\n<entry.content>`

#### Scenario: Successful import navigates to the story

- **WHEN** every call succeeds
- **THEN** the page SHALL `router.push({ name: "story", params: { series, story } })`

### Requirement: Tag sanitisation against backend validator

Before any lore PUT, `form.tags` SHALL be sanitised against the backend `isValidTag` rule (`writer/routes/lore.ts`: non-empty string, ≤ 100 characters, free of `[`, `]`, `,`, `\n`, `\r`), dropping empty-after-trim tags silently, over-length tags with the inline long-tag warning, and special-character tags with the inline warning naming the tag. The sanitised array SHALL feed the PUT body while `form.tags` stays untouched so users can see what was dropped.

#### Scenario: Tag with comma is dropped with warning
- **WHEN** the imported card supplies tag `"adventure, fantasy"`
- **THEN** the character lore PUT's `frontmatter.tags` SHALL NOT contain that tag, and the page SHALL display "已忽略含特殊字元的標籤：adventure, fantasy" inline

#### Scenario: All tags survive sanitisation
- **WHEN** every tag in `form.tags` passes `isValidTag`
- **THEN** the character lore PUT's `frontmatter.tags` SHALL equal the input array verbatim and no warning SHALL be displayed

#### Scenario: Empty and over-length tags are dropped
- **WHEN** `form.tags` contains `""`, `"   "`, and a 101-character tag
- **THEN** the empty tags SHALL be dropped silently, the over-length tag SHALL be dropped with the inline warning "已忽略過長標籤：<truncated preview>", and `form.tags` SHALL remain unchanged

### Requirement: Collision preflight before lore PUT

The lore PUT silently overwrites, so each PUT SHALL be preflighted with `GET /api/lore/series/:series/character/<characterFilename>` and, when `bookEntries.length > 0`, `GET /api/lore/series/:series/<worldInfoFilename>`, where 200 means collision and 404 clear. Any other status or thrown error SHALL fail closed with no `POST /init` or lore PUT. Acknowledgements SHALL be tracked per resolved filename and cleared whenever the filename changes.

#### Scenario: Existing character file blocks import until acknowledged
- **WHEN** the preflight GET against `<characterFilename>` returns 200
- **THEN** the page SHALL display the warning, render the unchecked overwrite checkbox, and disable 匯入

#### Scenario: Collision warning gates the import
- **WHEN** a preflight returns 200 for a resolved filename
- **THEN** the page SHALL display "已存在同名篇章：<filename>" beside that input and render an unchecked "覆寫現有篇章" checkbox
- **AND** 匯入 SHALL stay disabled until every colliding file's checkbox is on for its current resolved filename, or that filename is changed to one returning 404
- **AND** once acknowledged, the import SHALL proceed to the PUTs

#### Scenario: Acknowledged collision proceeds with PUT
- **WHEN** a collision was surfaced for the character file and the user toggles the overwrite checkbox on, then clicks 匯入
- **THEN** the page SHALL proceed with the documented call sequence and SHALL include the lore PUT for that file

#### Scenario: 404 preflight skips the warning
- **WHEN** both preflight GETs return 404
- **THEN** the page SHALL NOT display any collision warning and SHALL NOT render any overwrite checkbox

#### Scenario: Preflight non-200/non-404 status fails closed
- **WHEN** the preflight GET returns 401, 403, 500, or any status other than 200/404
- **THEN** the page SHALL surface "預檢篇章失敗：<status>" inline, and SHALL NOT issue any `POST /init` or lore PUT

#### Scenario: Preflight network error fails closed
- **WHEN** the preflight `fetch()` throws (e.g., offline)
- **THEN** the page SHALL surface "預檢篇章失敗：<error message>" inline, and SHALL NOT issue any subsequent request

#### Scenario: Filename change after acknowledgement re-runs preflight
- **WHEN** the user acknowledged a collision for `Hero.md`, then edits 角色檔案名稱 to `Other.md`, then clicks 匯入
- **THEN** the prior acknowledgement SHALL be cleared, the page SHALL re-run the preflight against `Other.md`, and SHALL re-block submission with a fresh unchecked 覆寫現有篇章 checkbox if `Other.md` also collides

#### Scenario: Retry after world_info PUT failure does not re-write the character file
- **WHEN** the character PUT succeeded but the world_info PUT failed in the same submission, and the user clicks 匯入 again without changing the character filename
- **THEN** the page SHALL skip the character preflight and the character PUT entirely, and SHALL retry only the world_info preflight + PUT

### Requirement: Series and story name validation

The page SHALL validate `seriesName` and `storyName` against the backend `isValidParam` rules in `writer/lib/middleware.ts` as the scenarios enumerate (non-empty trimmed, no `..`, `/`, `\`, or NUL, no leading `_`, no reserved platform directory name). Failure SHALL block submission with "系列名稱無效" or "故事名稱無效" beside the offending field and issue no backend request.

#### Scenario: Underscore-prefixed series name is rejected client-side
- **WHEN** the user enters `_bad` in 系列名稱 and clicks 匯入
- **THEN** the page SHALL block submission with "系列名稱無效" and SHALL NOT issue any backend request

#### Scenario: Reserved names and unsafe characters are rejected
- **WHEN** either name is empty or whitespace-only, contains `..`, `/`, `\`, or NUL, starts with `_`, or equals `lost+found`, `$RECYCLE.BIN`, `System Volume Information`, `.Spotlight-V100`, `.Trashes`, or `.fseventsd`
- **THEN** the corresponding "系列名稱無效" / "故事名稱無效" message SHALL block submission and no backend request SHALL be issued

### Requirement: Dirty-form guard on subsequent file pick

On each successful parse the page SHALL capture a hydration snapshot: a deep clone of the structured form state plus a snapshot of the per-import scalar fields. Picking a different file while the form is visible SHALL silently replace a deeply equal (clean) form; if any structured or scalar field differs, the page SHALL show the discard-confirmation prompt, where cancel discards the pick and preserves state, and confirm parses, replaces state, resets scalars, and takes a fresh snapshot.

#### Scenario: Clean form replaces silently on second pick
- **WHEN** the user has parsed a card and not edited any field, then picks a different PNG
- **THEN** the page SHALL parse the new file and replace the form state without showing the discard prompt

#### Scenario: Dirty form prompts for confirmation
- **WHEN** the user has parsed a card, edited the description textarea, then picks a different PNG
- **THEN** the page SHALL display the prompt "丟棄目前編輯並載入新檔案？" and SHALL NOT touch the form state until the user responds

#### Scenario: Cancel preserves form state
- **WHEN** the dirty-form prompt is displayed and the user clicks cancel
- **THEN** the form state SHALL remain exactly as it was before the file pick, and the new file SHALL NOT be parsed

#### Scenario: Edit to a scalar field alone is dirty
- **WHEN** the user has parsed a card and edited only one of `seriesName` / `storyName` / `characterFilename` / `worldInfoName` / `worldInfoFilename` (and no structured form field), then picks a different PNG
- **THEN** the page SHALL display the discard confirmation prompt before parsing the new file

#### Scenario: Confirming the discard prompt resets scalars and snapshots the new card
- **WHEN** the user confirms the dirty-form prompt
- **THEN** the new file SHALL be parsed, the form state replaced, the scalar fields reset from the new parse, and a fresh hydration snapshot captured


### Requirement: Filename derivation and validation

Each successful parse SHALL prefill the character filename input with a CJK-preserving slug of `parsed.name` plus `.md`, falling back to `character.md`, via the derivation pipeline in the scenarios. The world_info filename SHALL derive identically from `worldInfoName` (prefilled from `parsed.bookName`), falling back to `world_info.md`, and auto-re-derive on name changes until edited. Resolved filenames SHALL pass the scenario-listed validation or block 匯入 with the inline filename error.

#### Scenario: CJK character name yields a CJK filename
- **WHEN** the parsed card's `name` is `林小美`
- **THEN** the character filename input SHALL pre-fill with `林小美.md` (CJK preserved verbatim)

#### Scenario: Empty derivation falls back to character.md
- **WHEN** the parsed card's `name` is empty or contains only whitespace and forbidden characters
- **THEN** the character filename input SHALL pre-fill with `character.md`

#### Scenario: Path traversal in filename is rejected
- **WHEN** the user replaces the pre-filled character filename with `../foo.md` and clicks 匯入
- **THEN** the form SHALL block submission with the validation error and SHALL NOT issue the lore PUT

#### Scenario: World_info filename is derived from character_book.name
- **WHEN** the parsed card has `character_book.name` = "悠奈"
- **THEN** the world_info name input SHALL show "悠奈" and the world_info filename input SHALL show "悠奈.md"

#### Scenario: Empty character_book.name falls back to world_info.md
- **WHEN** the parsed card has no `character_book.name` or it is empty after trim
- **THEN** the world_info name input SHALL be empty and the world_info filename SHALL default to "world_info.md"

#### Scenario: Manual filename edit stops auto-derivation
- **WHEN** the user manually edits the world_info filename input from "悠奈.md" to "custom.md", then changes 世界篇章名稱
- **THEN** the filename SHALL remain "custom.md" and SHALL NOT re-derive from the name

#### Scenario: Filename slug derivation pipeline
- **WHEN** a character name is slugified
- **THEN** the steps SHALL be: NFC-normalise; replace each character matching `[\\/:*?"<>|\u0000-\u001F]` with `-`; collapse whitespace runs to a single `-`; trim leading/trailing `-` and `.`; append `.md`
- **AND** CJK Unified Ideographs (`\u3400-\u9FFF`, `\u4E00-\u9FFF`), Hiragana, Katakana, Hangul, and other non-ASCII letters SHALL be preserved verbatim with no transliteration or romanisation
- **AND** the user MAY override the pre-filled value at any time

#### Scenario: Resolved filename validation rules
- **WHEN** a resolved filename (with `.md` appended if missing) is validated before any network call
- **THEN** it SHALL match `^[^\\/:*?"<>|\u0000-\u001F]+\.md$`, SHALL NOT contain `..`, SHALL NOT start with `.` or `_`, and its UTF-8 byte length SHALL NOT exceed 255 bytes
- **AND** failure SHALL block 匯入 with "檔案名稱無效" beside the offending input

### Requirement: Source file bytes are never sent to the backend

The PNG bytes of the selected file SHALL never be uploaded to the backend through any endpoint. Only the JSON-shaped lore PUT bodies derived from the form state SHALL be transmitted.

#### Scenario: No multipart upload to the backend
- **WHEN** the user picks a PNG and clicks 匯入
- **THEN** no request body of `multipart/form-data` content type containing the PNG SHALL be issued to the server, and the only outgoing requests SHALL be the documented JSON POST/PUT calls

### Requirement: Base themed-btn styling

The application's shared stylesheet (`base.css`) SHALL include base styles for `.themed-btn` (not just `:hover`):

```css
.themed-btn {
  border: 1px solid var(--btn-border);
  border-radius: 4px;
  background: var(--btn-bg);
  padding: 8px 16px;
  color: inherit;
  cursor: pointer;
  font-size: inherit;
}
```

This ensures buttons using `.themed-btn` are visible and styled before hover. The existing `:hover` rule remains unchanged.

#### Scenario: themed-btn is visible without hover
- **WHEN** a `.themed-btn` element renders on any page
- **THEN** it SHALL have a visible border, background color, and padding — it SHALL NOT appear as unstyled/invisible text

### Requirement: File input styling

The file input inside the dropzone SHALL be visually styled as a button-like trigger:

- The native `<input type="file">` SHALL be visually hidden (opacity 0, position absolute)
- A styled `<label>` element with class `file-trigger` SHALL serve as the click target with button-like appearance (border, padding, hover state)
- The dropzone area SHALL display instructional text and the file-trigger label

#### Scenario: File input appears as a styled button
- **WHEN** the page loads
- **THEN** the file selector area SHALL display a styled button-like element for triggering file selection, not the browser's default file input widget

### Requirement: Required field indicators and validation feedback

Required fields (系列名稱, 故事名稱, 角色檔案名稱, 世界篇章檔案名稱) SHALL display a "必填" indicator next to the field label. When the user clicks 匯入 and validation fails:

1. Each invalid field SHALL receive a red border (`border-color: #b41e3c`) via a `.has-error` class on the `.field` container
2. A descriptive error message SHALL appear below the invalid input
3. The "必填" indicator on invalid fields SHALL turn red to visually reinforce the error

#### Scenario: Required fields show 必填 indicator
- **WHEN** the form is visible after card parse
- **THEN** the 系列名稱, 故事名稱, 角色檔案名稱, and 世界篇章檔案名稱 fields SHALL each display a "必填" label indicator

#### Scenario: Empty required fields show red border on submit
- **WHEN** the user clicks 匯入 with 系列名稱 and 故事名稱 both empty
- **THEN** both fields SHALL show a red border and their respective error messages ("系列名稱為必填", "故事名稱為必填")

#### Scenario: Validation errors clear on successful input
- **WHEN** a field previously showed an error and the user fills it correctly
- **THEN** the red border and error message SHALL be cleared on the next validation attempt (clicking 匯入 again)
