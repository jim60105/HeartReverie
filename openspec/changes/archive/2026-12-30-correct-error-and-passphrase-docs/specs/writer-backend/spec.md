# Writer backend

## ADDED Requirements

### Requirement: Error details in responses
An unexpected error of the server SHALL reach the client only as a generic message, over HTTP together with a status code, and its details SHALL only be logged. The error text of the LLM provider is no such detail: the server SHALL forward it, as the requirements "Upstream error diagnostics and app attribution" and "Mid-stream provider error detection" describe.

#### Scenario: Error text of the LLM provider is forwarded
- **WHEN** the LLM API answers a chat request with HTTP 401 and a body that contains `Invalid API key`
- **THEN** the server SHALL return HTTP 401 with a Problem Details body whose `detail` contains `Invalid API key`, and SHALL log the error text

#### Scenario: Internal server error is sanitized
- **WHEN** an unexpected error occurs while the server processes a chat request
- **THEN** the server SHALL return HTTP 500 with a generic message and SHALL NOT include stack traces or internal details in the response

## REMOVED Requirements

### Requirement: Error response sanitization

**Reason**: It forbade forwarding the error text of the LLM provider, which two newer requirements demand and the server does.

**Migration**: None. The requirement "Error details in responses" takes its place.
