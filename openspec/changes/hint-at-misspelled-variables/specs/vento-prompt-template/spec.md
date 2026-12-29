## MODIFIED Requirements

### Requirement: Dynamic known-variables for error suggestions

`buildVentoError()` SHALL accept an optional list of further variable names, so that the names of lore variables are among the candidates for the suggestion when an error message names an undefined variable.

#### Scenario: Lore variable typo gets suggestion
- **WHEN** `buildVentoError()` receives an error with the message `Variable 'lore_charcter' is not defined` and the additional name `lore_character`
- **THEN** the `suggestion` SHALL name `lore_character`

#### Scenario: No lore context still works
- **WHEN** `buildVentoError()` receives such an error without additional names
- **THEN** it SHALL consider only the core variables and the given plugin variables
