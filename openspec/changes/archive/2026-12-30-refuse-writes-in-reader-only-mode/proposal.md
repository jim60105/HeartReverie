# Proposal

## Why

`HEARTREVERIE_READER_ONLY=1` sounds like a server that nobody can change. In fact it only hides the settings of the plugins and skips one step at the start. Whoever has the passphrase can still edit chapters, change templates and lore, and start generations that cost money. The variable is mentioned in one line of the documentation for plugin authors.

## What Changes

- With the variable set to `1`, the server refuses every request that could change something: all HTTP requests except `GET`, `HEAD`, the prompt preview and the check and preview of templates, and all WebSocket messages except subscribing and aborting. The answer to a refused request is 403 with the type `reader-only`. **BREAKING** for a deployment that sets the variable and still writes.
- This also applies to the routes of plugins, without a change in the plugins.
- The settings routes of the plugins keep answering 404.
- The reader shows the reason of the server wherever it shows errors. The form for a new story, which ignored errors, now shows them, too.
- `.env.example`, `AGENTS.md` and the documentation describe the variable. The table of the API says that the two theme routes need no passphrase, which was missing there.
- Without the variable nothing changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `writer-backend`: reader-only mode over HTTP.
- `websocket-connection`: reader-only mode over the WebSocket, as an exception to ignoring unknown types.
- `story-selector`: failed creation of a story.
- `env-example`: the new entry.

## Impact

`writer/lib/reader-only.ts` (new), `writer/app.ts`, `writer/server.ts`, `writer/routes/ws-connection.ts`, `writer/routes/plugin-settings.ts`, `reader-src/src/components/StorySelector.vue`, tests, `.env.example`, `AGENTS.md`, five pages in `docs/`, `CHANGELOG.md`. The documentation and the wording of the message are reviewed by a person; see "Human review" in `design.md`.

## Batch:

- depends-on: keep-tests-out-of-playground
- depends-on: survive-broken-plugins
- depends-on: show-why-requests-fail

`show-why-requests-fail` makes the reader show the reason of a refused chat request and of a refused save or reset in the prompt editor. The other two only edit the same files: `AGENTS.md`, `writer/app.ts` and `docs/plugin-dev/api-routes.md`. `fix-settings-pages` changes another line of `docs/plugin-dev/settings.md` and can be applied before or after. Every change of the batch except `keep-tests-out-of-playground` adds an entry to `CHANGELOG.md`; keep both sides when they conflict.
