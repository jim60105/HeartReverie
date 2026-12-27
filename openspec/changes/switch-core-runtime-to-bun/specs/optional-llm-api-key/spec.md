# Spec Delta

## MODIFIED Requirements

### Requirement: Conditional Authorization header construction

The upstream LLM `fetch()` call SHALL build its request headers conditionally, including `Authorization` only when `LLM_API_KEY` resolves to a non-empty value. With the variable unset or empty, headers SHALL contain `Content-Type: application/json` and the three hard-coded OpenRouter attribution headers, and SHALL NOT contain an `Authorization` key at all. The previous unconditional `Bearer ${process.env.LLM_API_KEY}` interpolation SHALL be removed.

#### Scenario: Header map built without key

- **WHEN** `LLM_API_KEY` is unset or empty
- **THEN** the upstream request SHALL carry `Content-Type: application/json` and the three attribution headers, and SHALL NOT carry any `Authorization` header

#### Scenario: Bearer undefined no longer sent

- **GIVEN** the previous behaviour of unconditionally interpolating the env var into `Bearer ${process.env.LLM_API_KEY}`
- **WHEN** `LLM_API_KEY` is unset
- **THEN** the upstream request SHALL NOT contain the literal header value `Bearer undefined`, and no code path SHALL interpolate the variable unconditionally
