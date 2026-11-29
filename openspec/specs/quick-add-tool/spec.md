# Quick Add Tool

## Purpose

Single-form `/tools/new-series` page that bootstraps a new series + story folder pair in one submission, optionally seeding it with a character lore file and a world_info lore file under the story scope.

## Requirements

### Requirement: Quick-Add page route and form


The application SHALL provide `QuickAddPage.vue` mounted at `/tools/new-series` (route name `tools-new-series`, registered through `toolsChildren`), rendering a single `<form>` with eight inputs — 系列名稱, 故事名稱, 角色名稱, 角色檔案名稱, 角色設定內容, 世界篇章名稱, 世界篇章檔案名稱, 世界篇章內容 — in that order, followed by exactly one **建立** submit button and a status region.

#### Scenario: Page is reachable through the tools registry
- **WHEN** the user clicks "快速新增" in the header tools dropdown or the tools sidebar
- **THEN** the router SHALL navigate to `/tools/new-series` and `QuickAddPage.vue` SHALL render

#### Scenario: All form fields are present and labelled
- **WHEN** `QuickAddPage.vue` is rendered
- **THEN** all eight controls SHALL be present, each with a `<label>` whose text matches the Chinese label specified above

#### Scenario: Form control bindings and defaults

- **WHEN** `QuickAddPage.vue` is rendered
- **THEN** 系列名稱 and 故事名稱 SHALL be required text inputs bound to `seriesName` and `storyName`
- **AND** 角色名稱 SHALL be a text input bound to `characterName`, rendered as the H1 of the character lore body and used to derive the default filename
- **AND** 角色檔案名稱 and 世界篇章檔案名稱 SHALL be text inputs bound to `characterFilename` and `worldInfoFilename`, the latter pre-filled with the literal `world_info.md` as a placeholder/default
- **AND** 角色設定內容 and 世界篇章內容 SHALL be textareas bound to `characterContent` and `worldInfoContent`

#### Scenario: world_info display name input is bound to worldInfoName

- **WHEN** `QuickAddPage.vue` is rendered
- **THEN** 世界篇章名稱 SHALL be a text input bound to `worldInfoName`
- **AND** it SHALL be used as the H1 of the world_info lore body and as the derivation source for a blank world_info filename

### Requirement: Required fields enforcement

The form SHALL require non-empty trimmed values for **系列名稱** and **故事名稱**. The submit button SHALL be disabled while either of these required values is empty, and submission SHALL also be guarded server-side by the existing `/api/stories/:series/:name/init` validation. Series and story name validation SHALL reject reserved directory names per the existing backend rule (filenames starting with `.` or `_`, plus the existing reserved literals).

#### Scenario: Submit disabled until required fields are filled
- **WHEN** the user has entered only the series name and the story name field is empty
- **THEN** the **建立** button SHALL be disabled

#### Scenario: Series name is required
- **WHEN** the user submits with an empty series name
- **THEN** the form SHALL block submission and display "系列名稱為必填" inline next to the field

#### Scenario: Story name is required
- **WHEN** the user submits with an empty story name
- **THEN** the form SHALL block submission and display "故事名稱為必填" inline next to the field

### Requirement: All-or-skipped rule for optional lore groups


For each optional lore group, activity SHALL be determined by the trimmed display-name and body fields only; the filename field SHALL NOT participate. Both empty SHALL skip the group's PUT, both filled SHALL activate it, and exactly one filled SHALL block submission with "請填寫名稱與內容，或將兩者都留空" beside that group. An active group's filename SHALL be auto-filled when blank and MAY be overridden.

#### Scenario: Both groups inactive submits with story-only
- **WHEN** all four name+body fields (角色名稱, 角色設定內容, 世界篇章名稱, 世界篇章內容) are empty after trimming and the user clicks 建立 — even if the world_info filename still shows its default `world_info.md`
- **THEN** the form SHALL submit, the backend SHALL receive only the story-init call, and no lore PUT calls SHALL be issued

#### Scenario: Character group active triggers character lore PUT
- **WHEN** the user fills 角色名稱 and 角色設定內容 (filename left blank), leaves world_info name+body empty, and clicks 建立
- **THEN** the form SHALL issue exactly one story-init call and one character lore PUT, the lore PUT URL SHALL use the auto-derived character filename, and SHALL NOT issue a world_info lore PUT

#### Scenario: World_info group active triggers world_info lore PUT
- **WHEN** the user fills 世界篇章名稱 and 世界篇章內容, leaves character name+body empty, and clicks 建立
- **THEN** the form SHALL issue exactly one story-init call and one world_info lore PUT, and SHALL NOT issue a character lore PUT

#### Scenario: Default world_info filename alone does not activate the group
- **WHEN** the user has entered series + story names, has not touched any character or world_info field, and the world_info filename input still shows its placeholder `world_info.md`
- **THEN** the world_info group SHALL be considered inactive and no world_info lore PUT SHALL be issued

#### Scenario: Partial character group blocks submission
- **WHEN** the user fills 角色名稱 but leaves 角色設定內容 empty
- **THEN** the form SHALL block submission, display "請填寫名稱與內容，或將兩者都留空" beside the character group, and issue no network calls

#### Scenario: Partial world_info group blocks submission
- **WHEN** the user enters 世界篇章名稱 but leaves 世界篇章內容 empty
- **THEN** the form SHALL block submission, display the same message beside the world_info group, and issue no network calls

#### Scenario: Active group filename defaults to derived or pre-filled value

- **GIVEN** the character group is active and 角色檔案名稱 is blank
- **WHEN** the form submits
- **THEN** the character filename SHALL be derived from `characterName` per the filename-derivation requirement
- **AND** the world_info group SHALL use its pre-filled `world_info.md` when the user has not overridden it
- **AND** a user-supplied filename SHALL be used after `.md` auto-extension

#### Scenario: group activity uses only the trimmed name and body fields

- **WHEN** activity is evaluated for an optional lore group
- **THEN** the character group SHALL be active iff `characterName.trim() !== ""` AND `characterContent.trim() !== ""`
- **AND** the world_info group SHALL be active iff `worldInfoName.trim() !== ""` AND `worldInfoContent.trim() !== ""`
- **AND** the filename field SHALL be treated as a `placeholder/derived` value and SHALL NOT participate in the activity test
- **AND** a partially filled `{display name, body}` pair SHALL block submission

### Requirement: Submission orchestration and call sequence


On submit, the page SHALL issue calls sequentially via `fetch` with `useAuth().getAuthHeaders()` and stop at the first failure: `POST /api/stories/:seriesName/:storyName/init`, then the character lore PUT if active, then the world_info lore PUT if active. Lore URLs SHALL be scope-relative (bare filename, no `_lore/` segment) and `.md` SHALL be appended when missing.

#### Scenario: Successful create-only submission (no lore)
- **WHEN** the user submits with only series and story names
- **THEN** the page SHALL issue exactly one POST to `/api/stories/<series>/<story>/init`, on 201 or 200 SHALL navigate to `/<series>/<story>`, and SHALL NOT issue any lore PUT

#### Scenario: Successful submission with character only
- **WHEN** the user submits with the character group active and the world_info group skipped
- **THEN** the page SHALL issue the init POST followed by a single PUT whose URL is exactly `/api/lore/story/<series>/<story>/<characterFilename>` (no `_lore/` segment), with the documented body shape, then navigate to the story route

#### Scenario: Lore PUT URL does not contain a _lore segment
- **WHEN** the form issues a character or world_info lore PUT for any submission
- **THEN** the request URL SHALL NOT contain the substring `/_lore/` anywhere in its pathname

#### Scenario: Frontmatter contains only enabled and priority
- **WHEN** the form issues either lore PUT
- **THEN** the JSON body's `frontmatter` object SHALL contain exactly the keys `enabled` and `priority`, SHALL NOT contain a `name` key, and SHALL NOT contain a `tags` key

#### Scenario: Successful submission with both lore groups
- **WHEN** the user submits with both groups active
- **THEN** the page SHALL issue the init POST, then the character PUT, then the world_info PUT in that order, and SHALL NOT issue the world_info PUT before the character PUT

#### Scenario: Init failure halts the sequence
- **WHEN** the init POST returns a non-2xx response
- **THEN** the page SHALL NOT issue any lore PUT, SHALL surface the error inline with the message "建立故事失敗：<server message>", and SHALL NOT navigate

#### Scenario: Character PUT failure halts before world_info
- **WHEN** the character PUT returns a non-2xx response
- **THEN** the page SHALL NOT issue the world_info PUT, SHALL surface the error inline with the message "建立角色篇章失敗：<server message>", and SHALL NOT navigate

#### Scenario: World_info PUT failure does not roll back prior writes
- **WHEN** the world_info PUT returns a non-2xx response after the character PUT succeeded
- **THEN** the page SHALL surface the error inline with the message "建立世界篇章失敗：<server message>", SHALL NOT navigate, SHALL NOT delete the already-written character lore file, and SHALL allow the user to fix the world_info fields and retry; on retry the previously-successful steps MAY be re-issued because both the init endpoint and lore PUT are idempotent

#### Scenario: Existing story shows a non-blocking notice and proceeds
- **WHEN** the init POST returns HTTP 200 because the story directory already exists
- **THEN** the page SHALL display the non-blocking notice "已沿用現有故事資料夾" and SHALL proceed to the lore writes (if any) exactly as it does after a 201 response

#### Scenario: Filename auto-extends to .md
- **WHEN** the user types `hero` into 角色檔案名稱 (no extension) and submits with the character group active
- **THEN** the request URL SHALL be `/api/lore/story/<series>/<story>/hero.md` (the form appends `.md`)

#### Scenario: Lore PUT body carries the H1 display name and markdown content

- **WHEN** the form issues a lore PUT for an active group
- **THEN** the body SHALL be `{ frontmatter: { enabled: true, priority: 0 }, content: "# <displayName>\n\n<content>" }`
- **AND** the display name SHALL NOT be sent in frontmatter because the backend frontmatter validator accepts only `tags`, `priority`, and `enabled`
- **AND** `tags` SHALL be omitted so the lore-storage implicit tag rules supply retrieval keys

#### Scenario: Progress display and success navigation

- **WHEN** the user submits and the calls are in flight
- **THEN** the submit button SHALL be disabled and the status region SHALL display "建立中…" plus the current step name
- **AND** on full success the page SHALL navigate via `router.push({ name: "story", params: { series: seriesName, story: storyName } })`
- **AND** on failure it SHALL display the failed step name plus the response error text, SHALL NOT navigate, and SHALL allow retry by clicking 建立 again

#### Scenario: exact init and lore PUT call shapes

- **GIVEN** both lore groups are active
- **WHEN** the page submits
- **THEN** the init call SHALL be `POST /api/stories/:seriesName/:storyName/init`, creating the story directory and an empty `001.md`
- **AND** the character write SHALL be `PUT /api/lore/story/:seriesName/:storyName/<characterFilename>` with body `{ frontmatter: { enabled: true, priority: 0 }, content: "# <characterName>\n\n<characterContent>" }`
- **AND** the world_info write SHALL be `PUT /api/lore/story/:seriesName/:storyName/<worldInfoFilename>` with body `{ frontmatter: { enabled: true, priority: 0 }, content: "# <worldInfoName>\n\n<worldInfoContent>" }`
- **AND** every request SHALL carry the `X-Passphrase` header obtained from `useAuth().getAuthHeaders()`
- **AND** the backend `writer/routes/lore.ts` `scopeSegments` prepends `_lore/` internally, so a client-side segment would produce a duplicated `_lore/_lore/` directory

### Requirement: Lore-file collision detection (preflight)


The lore PUT overwrites any existing file silently, so Quick-Add SHALL preflight each active group with `GET /api/lore/story/:series/:story/<filename>` on the same scope-relative path. A 200 SHALL surface "已存在同名篇章：<filename>" with an unchecked overwrite checkbox and disable 建立 until every colliding group is acknowledged for its current filename; a 404 SHALL proceed. Any other status or network error SHALL fail closed with "預檢篇章失敗：<reason>" and no `/init` or PUT.

#### Scenario: Preflight detects an existing character file
- **WHEN** the user submits with the character group active and the preflight GET returns 200
- **THEN** the form SHALL NOT issue the character PUT, SHALL surface "已存在同名篇章：<filename>" beside the character group, SHALL render an unchecked 覆寫現有篇章 checkbox, and SHALL disable the 建立 button
- **AND** the acknowledgement SHALL be tracked per resolved filename, so editing the filename clears it and forces a fresh preflight on the next submit

#### Scenario: Overwrite checkbox unblocks the write
- **WHEN** a collision was surfaced for a group and the user toggles the 覆寫現有篇章 checkbox on, then clicks 建立
- **THEN** the form SHALL re-run the preflight (still returns 200) and SHALL proceed with the PUT for that group, treating the overwrite as confirmed

#### Scenario: Preflight 404 proceeds without prompting
- **WHEN** the preflight GET returns 404 for an active group
- **THEN** the form SHALL proceed directly to the PUT for that group without surfacing the warning or rendering an overwrite checkbox

#### Scenario: Preflight non-200/non-404 status fails closed
- **WHEN** the preflight GET returns 401, 403, 500, or any status other than 200/404
- **THEN** the form SHALL surface "預檢篇章失敗：<status>" inline, SHALL NOT issue the `POST /init` request, and SHALL NOT issue any lore PUT

#### Scenario: Preflight network error fails closed
- **WHEN** the preflight `fetch()` throws (e.g., offline, DNS failure)
- **THEN** the form SHALL surface "預檢篇章失敗：<error message>" inline, and SHALL NOT issue any subsequent request

#### Scenario: Filename change after acknowledgement re-runs preflight
- **WHEN** the user acknowledged a collision for `Hero.md`, then edits 角色檔案名稱 to `Other.md`, then clicks 建立
- **THEN** the prior acknowledgement SHALL be cleared, the form SHALL re-run the preflight against `Other.md`, and SHALL re-block submission with a fresh unchecked 覆寫現有篇章 checkbox if `Other.md` also collides

#### Scenario: Retry after a partial failure does not re-write previously-successful files
- **WHEN** the character PUT succeeded but the world_info PUT failed in the same submission, and the user fixes the world_info field and clicks 建立 again
- **THEN** the form SHALL skip the character preflight and the character PUT for the already-written filename, SHALL proceed directly to the world_info preflight + PUT, and SHALL surface no fresh collision prompt for the character file

#### Scenario: the lore endpoint overwrites without preflight

- **GIVEN** `writer/routes/lore.ts` `handleWritePassage` performs no preflight and returns 200 on overwrite
- **WHEN** Quick-Add PUTs to an existing lore filename
- **THEN** the file SHALL be overwritten silently, which is why Quick-Add runs its own preflight first

### Requirement: Filename derivation and validation


For each active lore group the resolved filename SHALL be derived when the user input is blank, then validated. Character filenames SHALL derive from `characterName` by NFC normalisation, replacing `[\\/:*?"<>|\u0000-\u001F]` with `-`, collapsing whitespace runs to `-`, trimming leading/trailing `-` and `.`, and appending `.md`, preserving CJK verbatim with fallback `character.md`; world_info SHALL use the same rule with fallback `world_info.md`.

#### Scenario: CJK character name yields a CJK filename
- **WHEN** the user enters `林小美` in 角色名稱, leaves 角色檔案名稱 blank, fills 角色設定內容, and submits
- **THEN** the derived filename SHALL be `林小美.md` (CJK preserved verbatim) and the PUT URL SHALL be `/api/lore/story/<series>/<story>/林小美.md` (subject to standard URL encoding)

#### Scenario: Empty derivation falls back to character.md
- **WHEN** the user enters only whitespace and forbidden characters in 角色名稱 (e.g. `///`), leaves 角色檔案名稱 blank, fills 角色設定內容, and submits
- **THEN** the derived filename SHALL be `character.md`

#### Scenario: Path traversal in filename is rejected
- **WHEN** the user enters `../foo.md` in 角色檔案名稱
- **THEN** the form SHALL block submission with the validation error and SHALL NOT issue the lore PUT

#### Scenario: Underscore-prefixed filename is rejected
- **WHEN** the user enters `_hidden.md` in 世界篇章檔案名稱
- **THEN** the form SHALL block submission with the validation error

#### Scenario: Filename validation constraints

- **WHEN** a resolved filename is validated
- **THEN** it SHALL match `^[^\\/:*?"<>|\u0000-\u001F]+\.md$`, contain no `..` substring, not start with `.` or `_`, and not exceed 255 bytes when UTF-8 encoded
- **AND** any failure SHALL block submission with "檔案名稱無效" beside the field
- **AND** the pattern SHALL exclude path separators, Windows-reserved characters, and control characters while allowing CJK and other non-ASCII letters

#### Scenario: CJK characters are preserved verbatim

- **WHEN** the character name contains CJK Unified Ideographs (`\u3400-\u9FFF`, `\u4E00-\u9FFF`), Hiragana, Katakana, Hangul, or other non-ASCII letters
- **THEN** those characters SHALL be preserved verbatim in the derived filename
- **AND** no transliteration or romanisation SHALL occur

#### Scenario: derivation step sequence and world_info source field

- **WHEN** a filename is derived for an active group
- **THEN** the derivation SHALL apply (a) NFC normalisation, (b) forbidden-character replacement, (c) whitespace collapsing, `, (d) trimming leading/trailing` `-` and `.`, `, (e) appending` `.md`
- **AND** `. CJK Unified Ideographs (` `\u3400-\u9FFF`, `\u4E00-\u9FFF` `)` SHALL be preserved verbatim
- **AND** the world_info group SHALL apply the same rule to `worldInfoName` with fallback `world_info.md`

### Requirement: Series and story name validation


The form SHALL validate `seriesName` and `storyName` against the same rules as the backend `isValidParam` in `writer/lib/middleware.ts`: trimmed non-empty, no `..`, `/`, `\`, or NUL, not starting with `_`, and not a reserved platform directory name. Failures SHALL block submission, show "系列名稱無效" or "故事名稱無效" beside the field, and issue no `/init` or lore PUT.

#### Scenario: Underscore-prefixed series name is rejected client-side
- **WHEN** the user enters `_secret` in 系列名稱 and submits
- **THEN** the form SHALL block submission with "系列名稱無效" and SHALL NOT issue any backend request

#### Scenario: Reserved platform directory name as story is rejected
- **WHEN** the user enters `lost+found` in 故事名稱 and submits
- **THEN** the form SHALL block submission with "故事名稱無效"

#### Scenario: All reserved platform directory names are rejected

- **WHEN** the user enters `lost+found`, `$RECYCLE.BIN`, `System Volume Information`, `.Spotlight-V100`, `.Trashes`, or `.fseventsd` as the series or story name
- **THEN** the form SHALL block submission with "系列名稱無效" or "故事名稱無效"
- **AND** values containing `..`, `/`, `\`, or NUL SHALL likewise be rejected
- **AND** no backend request SHALL be issued

