# Tasks

Follow `design.md`. Run commands from the core repository root. Save the last summary line of `deno task test:backend` on the base commit first; it has the form `ok | N passed (M steps)`.

## 1. Conversion

- [ ] 1.1 Convert the non-WebSocket files under `tests/writer/routes/`. Verify with `deno test -A tests/writer/routes/`.
- [ ] 1.2 Convert the `ws*` route tests and `tests/writer/runtime/`. Verify with `deno test -A tests/writer/routes/ tests/writer/runtime/`.
- [ ] 1.3 Convert `tests/plugins/`, `tests/themes/` and `scripts/__tests__/`. Verify with `deno test -A tests/plugins/ tests/themes/ scripts/__tests__/`.

## 2. Integration

- [ ] 2.1 `git grep -nE '\bDeno\.' -- tests scripts/__tests__ ':!tests/_support'` lists only SSTI payload strings, and `git grep -nE '@std/(path|fs)' -- tests scripts/__tests__` prints nothing.
- [ ] 2.2 Run `deno task fmt:check && deno task lint && deno task test:coverage`. The backend run reports at least the saved N and M, and the gate passes at 85.
