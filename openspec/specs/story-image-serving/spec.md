# story-image-serving

## Purpose

HTTP endpoints that serve generated story image files and their metadata from the per-story `_images/` directory under `PLAYGROUND_DIR`, with passphrase authentication, strict filename validation, content-type inference, long-lived caching, and `X-Content-Type-Options: nosniff` to defeat MIME-sniffing attacks.

## Requirements

### Requirement: Story image serving route

The server SHALL expose `GET /api/stories/:series/:story/images/:filename` to serve generated story images from `PLAYGROUND_DIR/<series>/<story>/_images/<filename>`, requiring passphrase authentication. The `filename` parameter MUST match `^[\w\-\.]+$`; filenames containing other characters SHALL be rejected with 400. `Content-Type` SHALL be inferred from the file extension, responses SHALL carry `Cache-Control: public, max-age=31536000, immutable`, and a missing file SHALL return 404.

#### Scenario: Image served successfully with correct content-type

- **GIVEN** a generated image `ch01_000.avif` exists at `PLAYGROUND_DIR/my-series/my-story/_images/ch01_000.avif`
- **WHEN** a client sends `GET /api/stories/my-series/my-story/images/ch01_000.avif` with a valid passphrase
- **THEN** the server SHALL respond with 200, `Content-Type: image/avif`, `Cache-Control: public, max-age=31536000, immutable`, and the binary file content

#### Scenario: Image request with path traversal rejected (400)

- **WHEN** a client sends `GET /api/stories/my-series/my-story/images/../../etc/passwd`
- **THEN** the server SHALL respond with 400
- **AND** this SHALL hold because the `filename` parameter must match `^[\w\-\.]+$` (alphanumeric characters, hyphens, underscores, and dots only)

#### Scenario: Non-existent image returns 404

- **GIVEN** no file exists at the resolved path
- **WHEN** a client sends `GET /api/stories/my-series/my-story/images/missing.png` with a valid passphrase
- **THEN** the server SHALL respond with 404

#### Scenario: Supported extensions map to content types

- **WHEN** a client requests an existing image with a `.avif`, `.webp`, `.png`, `.jpg`, or `.jpeg` extension
- **THEN** the `Content-Type` SHALL be `image/avif`, `image/webp`, `image/png`, `image/jpeg`, or `image/jpeg` respectively

#### Scenario: Both endpoints require passphrase

- **WHEN** a client sends `GET /api/stories/:series/:story/images/:filename` without a valid passphrase
- **THEN** the server SHALL respond with 401

### Requirement: Image metadata API

The server SHALL expose `GET /api/stories/:series/:story/image-metadata?chapter=<N>`, protected by passphrase authentication, returning the image metadata entries for that chapter read from `PLAYGROUND_DIR/<series>/<story>/_images/_metadata.json`. The `chapter` query parameter is required and SHALL be an integer. `status` SHALL be one of `"generating"`, `"ready"`, or `"failed"`, and a missing metadata file SHALL yield `{ images: [] }`.

#### Scenario: Metadata returns empty array when no images generated

- **GIVEN** no `_metadata.json` file exists for the story
- **WHEN** a client sends `GET /api/stories/my-series/my-story/image-metadata?chapter=1` with a valid passphrase
- **THEN** the server SHALL respond with 200 and `{ "images": [] }`

#### Scenario: Metadata returns image list with status for specific chapter

- **GIVEN** `_metadata.json` contains entries for chapter 1 with various statuses
- **WHEN** a client sends `GET /api/stories/my-series/my-story/image-metadata?chapter=1` with a valid passphrase
- **THEN** the server SHALL respond with 200 and a JSON body containing the image entries for chapter 1

#### Scenario: Metadata filters by chapter number

- **GIVEN** `_metadata.json` contains entries for chapters 1 and 2
- **WHEN** a client sends `GET /api/stories/my-series/my-story/image-metadata?chapter=2`
- **THEN** the server SHALL respond with only the images belonging to chapter 2

#### Scenario: Metadata entries carry the documented fields

- **GIVEN** `_metadata.json` contains an entry for chapter 1
- **WHEN** a client sends `GET /api/stories/my-series/my-story/image-metadata?chapter=1` with a valid passphrase
- **THEN** the response body SHALL have the format `{ images: [{ index, title, filename, prompt, nlPrompt, status, width, height }] }`
- **AND** each `status` SHALL be one of `"generating"`, `"ready"`, or `"failed"`

#### Scenario: Both endpoints require passphrase

- **WHEN** a client sends `GET /api/stories/:series/:story/image-metadata?chapter=1` without a valid passphrase
- **THEN** the server SHALL respond with 401

### Requirement: Image responses SHALL carry `X-Content-Type-Options: nosniff`

Every successful response from `GET /api/stories/:series/:story/images/:filename` SHALL include `X-Content-Type-Options: nosniff` alongside `Content-Type` and `Cache-Control`, so browsers cannot MIME-sniff a polyglot image as `text/html` or `application/javascript` and execute embedded payloads. The header SHALL be present for all four supported image types (`.avif`, `.webp`, `.png`, `.jpg`/`.jpeg`); error responses (`400`, `404`) need not carry it.

#### Scenario: AVIF response carries nosniff

- **GIVEN** `playground/my-series/my-story/_images/ch01_000.avif` exists
- **WHEN** the caller `GET /api/stories/my-series/my-story/images/ch01_000.avif` with a valid passphrase
- **THEN** the response status is `200`, `Content-Type` is `image/avif`, and `X-Content-Type-Options` is `nosniff`

#### Scenario: PNG response carries nosniff

- **GIVEN** `playground/my-series/my-story/_images/ch01_001.png` exists
- **WHEN** the caller `GET /api/stories/my-series/my-story/images/ch01_001.png` with a valid passphrase
- **THEN** the response includes `X-Content-Type-Options: nosniff`

#### Scenario: nosniff is a defense-in-depth measure from the plugin audit

- **WHEN** the image-serving headers are reviewed
- **THEN** `X-Content-Type-Options: nosniff` SHALL be documented as a defense-in-depth measure recommended by the `audit-plugins` review of the sd-webui image pipeline
