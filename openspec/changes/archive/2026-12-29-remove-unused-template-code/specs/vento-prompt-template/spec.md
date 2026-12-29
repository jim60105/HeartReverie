# vento-prompt-template

## REMOVED Requirements

### Requirement: Dynamic known-variables for error suggestions

**Reason**: The Vento engine never throws an error that names an undefined variable; such a variable renders as empty text. The code for this suggestion could not run.

**Migration**: The requirement "Misspelt template variables" of `prompt-preview` covers misspelled names, also those of lore variables.
