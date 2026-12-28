# Spec Delta

## ADDED Requirements

### Requirement: Start script follows its own checkout

`scripts/serve.sh` SHALL start the checkout that contains the script, whatever the name and location of that checkout. `PORT`, `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` from the calling environment SHALL win over the defaults of the script, and a port argument SHALL win over `PORT`.

#### Scenario: Checkout in another location
- **WHEN** the script runs from a checkout outside `~/repos/HeartReverie` and none of the variables is set
- **THEN** the server SHALL start in that checkout with its `playground/` and `reader-dist/`
- **AND** the plugin directory SHALL be `HeartReverie_Plugins` beside the checkout

#### Scenario: Caller chooses the directories
- **WHEN** `PLUGIN_DIR`, `PLAYGROUND_DIR` and `READER_DIR` are set in the calling environment
- **THEN** the server SHALL receive these values unchanged

#### Scenario: Port argument and variable
- **WHEN** `PORT` is set in the calling environment and the script gets another port as its argument
- **THEN** the server SHALL listen on the port of the argument

#### Scenario: Invalid port
- **WHEN** the resulting port is not a number from 1 to 65535
- **THEN** the script SHALL exit non-zero before it starts the server
