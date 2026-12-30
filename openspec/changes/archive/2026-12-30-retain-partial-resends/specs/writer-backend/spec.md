# Spec Delta

## MODIFIED Requirements

### Requirement: Chat resend endpoint

The server SHALL expose `POST /api/stories/:series/:name/chat/resend` with the chat body and errors. It SHALL apply the replacement policy of `chapter-editing` and add `incompleteReason` to successful results only for accepted incomplete replacements.

#### Scenario: Successful resend
- **WHEN** a client sends `{ "message": "retry" }` to the endpoint for a story with two chapters and the generation completes
- **THEN** the server SHALL return HTTP 200 with the `chapter` 2 and its new content

#### Scenario: Provider returns no text
- **WHEN** the provider ends the response without any text
- **THEN** the server SHALL return HTTP 502, and both chapters SHALL have their old content

#### Scenario: Invalid message
- **WHEN** `message` is missing, empty or not a string
- **THEN** the server SHALL return HTTP 400 and change no file

#### Scenario: Incomplete HTTP result
- **WHEN** a replacement with usable body text commits after filtering, interrupted delivery or another provider incomplete reason
- **THEN** HTTP 200 SHALL include the chapter, content, usage and `incompleteReason` equal to `content_filter`, `interrupted` or `provider_incomplete` respectively
