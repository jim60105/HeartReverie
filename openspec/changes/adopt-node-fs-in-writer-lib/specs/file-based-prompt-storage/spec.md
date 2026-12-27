# Spec Delta

## MODIFIED Requirements

### Requirement: readTemplate prompt-file helper canonical home is a library module

`readTemplate` SHALL reside canonically in the library module `writer/lib/prompt-file.ts` and keep its prior signature and read-with-fallback behaviour: read `config.PROMPT_FILE`, fall back to `system.md` under `config.ROOT_DIR` on `ENOENT` reporting `source: "default"`, and rethrow any other error. `writer/routes/prompt.ts` SHALL retain a re-export so existing importers resolve it without call-site changes.

#### Scenario: Custom prompt file is read when present

- **WHEN** `readTemplate` is called and a file exists at `config.PROMPT_FILE`
- **THEN** it SHALL return `{ content: <file content>, source: "custom" }`
- **AND** its return shape SHALL be `{ content, source: "custom" | "default" }`

#### Scenario: Fallback to system.md when custom file missing

- **WHEN** `readTemplate` is called and no file exists at `config.PROMPT_FILE` (`ENOENT`)
- **THEN** it SHALL read `system.md` under `config.ROOT_DIR` and return `{ content: <system.md content>, source: "default" }`

#### Scenario: Non-NotFound errors propagate

- **WHEN** reading `config.PROMPT_FILE` throws an error other than `ENOENT`
- **THEN** `readTemplate` SHALL rethrow that error and SHALL NOT fall back to `system.md`

#### Scenario: Re-export keeps the routes path working

- **WHEN** a module imports `readTemplate` from `writer/routes/prompt.ts`
- **THEN** the import SHALL resolve via the re-export to the implementation in `writer/lib/prompt-file.ts`, and the prompt GET/PUT route handlers SHALL continue to call `readTemplate` unchanged
- **AND** the re-export line SHALL be `export { readTemplate } from "../lib/prompt-file.ts";`

### Requirement: Template writes use atomic write with backup and symlink rejection

All file writes performed by the templates route SHALL follow the atomic write + backup pattern: (a) copy the existing target (if any) to `<target>.bak`, rotating to `<target>.bak.<timestamp>` if `.bak` already exists; (b) write to a unique temp file `<parent>/.<basename>.tmp.<uuid>` within the realpath-resolved parent directory; (c) `rename` to the final target. If the target exists and is a symlink (verified via `lstat`), the write SHALL be rejected with status `400`.

#### Scenario: Write creates backup before overwrite

- **GIVEN** `system.md` exists
- **WHEN** the templates route writes new content
- **THEN** `system.md.bak` exists with the prior content
- **AND** `system.md` contains the new content
- **AND** no intermediate temp file remains in the parent directory

#### Scenario: Second write rotates backup

- **GIVEN** `system.md.bak` already exists from a prior write
- **WHEN** a second write succeeds
- **THEN** a file named `system.md.bak.<timestamp>` is created
- **AND** the prior `.bak` is preserved

#### Scenario: Symlink target is rejected

- **GIVEN** `system.md` is a symlink to another file
- **WHEN** the templates route attempts to write
- **THEN** the response is `400`
- **AND** the symlink and its target are unchanged

#### Scenario: Concurrent writes never produce partial content

- **WHEN** two `PUT /api/templates` requests race against the same target with different sources A and B
- **THEN** the final file contents are byte-for-byte equal to exactly one of A or B (no partial writes, no torn renames)
- **AND** at least one of `.bak` or `.bak.<ts>` files exists containing some prior version
- **AND** no temp file remains

> Note: with two concurrent writers, the `.bak` chain is best-effort — the exact prior content captured by each `.bak` depends on interleaving. Implementations SHOULD serialize writes per target via an in-process mutex keyed on the resolved absolute path to keep `.bak` deterministic; this MUST NOT block reads.

### Requirement: Lore passage paths are writable via lore: prefix

The templates route SHALL accept `templatePath` writes prefixed `lore:global:<rel>`, `lore:series:<series>:<rel>`, or `lore:story:<series>:<story>:<rel>`, resolving each to its scope path as the scenarios define. `<series>` and `<story>` segments SHALL be validated (no path separators, no `..`), and the final path SHALL pass `isPathContained` + `realpath` containment under the scope root. Writes SHALL use the same atomic write + backup + symlink rejection pattern.

#### Scenario: Series-scoped lore write succeeds

- **GIVEN** `playground/demo/_lore/character/alice.md` exists
- **WHEN** the caller posts `PUT /api/templates` with `templatePath: "lore:series:demo:character/alice.md"` and valid source
- **THEN** the file is updated atomically
- **AND** the `.bak` backup is created

#### Scenario: Lore prefix path resolution

- **GIVEN** the `${PLAYGROUND_DIR}` root
- **WHEN** a write targets each lore prefix
- **THEN** `lore:global:<rel>` SHALL resolve to `${PLAYGROUND_DIR}/_lore/<rel>`, `lore:series:<series>:<rel>` to `${PLAYGROUND_DIR}/<series>/_lore/<rel>`, and `lore:story:<series>:<story>:<rel>` to `${PLAYGROUND_DIR}/<series>/<story>/_lore/<rel>`
- **AND** the accepted `templatePath` values SHALL be `templatePath: "lore:global:<rel>"`, `"lore:series:<series>:<rel>"`, and `"lore:story:<series>:<story>:<rel>"`

#### Scenario: Story-scoped lore write succeeds

- **GIVEN** `playground/demo/ch01/_lore/scene/opening.md` exists
- **WHEN** the caller posts `PUT /api/templates` with `templatePath: "lore:story:demo:ch01:scene/opening.md"` and valid source
- **THEN** the file is updated atomically

#### Scenario: Traversal in lore path rejected

- **WHEN** the caller posts with `templatePath: "lore:global:../etc/passwd"`
- **THEN** the response status is `400`
- **AND** no file outside the lore directory is touched

#### Scenario: Invalid series segment rejected

- **WHEN** the caller posts with `templatePath: "lore:series:../evil:alice.md"`
- **THEN** the response status is `400`
