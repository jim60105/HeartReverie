# Spec Delta

## REMOVED Requirements

### Requirement: Deno file system APIs

**Reason**: The rule names a runtime API instead of an observable behaviour, and the backend no longer uses that API.

**Migration**: Filesystem behaviour is covered by `server-runtime`, `container-file-permissions` and `error-handling-conventions`.

### Requirement: Deno path utilities

**Reason**: The rule names a runtime API instead of an observable behaviour, and the backend no longer uses that API.

**Migration**: Path containment is covered by the capabilities that own each route.

### Requirement: Deno environment and crypto

**Reason**: The rule names a runtime API instead of an observable behaviour, and the backend no longer uses that API.

**Migration**: Configuration is covered by `unified-server`; constant-time comparison by `websocket-connection`.
