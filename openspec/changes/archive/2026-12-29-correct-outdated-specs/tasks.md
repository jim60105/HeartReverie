# Tasks

Use the texts in `design.md`. Run commands from the repository root. Edit nothing between `## Requirements` and the next `## ` heading of a main spec. Commit with a Conventional Commit message (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout.

## 1. Text outside requirements

- [x] 1.1 Replace the introduction, the Purpose and the "Acceptance Criteria" in `openspec/specs/containerization/spec.md`. Verify that `git diff -U0` for the file shows hunks only above `## Requirements` and below `## Acceptance Criteria`.
- [x] 1.2 Replace the Purpose in `openspec/specs/gitignore-config/spec.md`. Verify that `git diff -U0` for the file shows one hunk above `## Requirements`.

## 2. Container context

- [x] 2.1 Remove the Rust entry from `.containerignore`. Verify that `git ls-files plugins/state` and `grep -in rust .containerignore` print nothing, and that `podman build -t f1-specs:latest .` succeeds.

## 3. Acceptance

- [x] 3.1 Check the corrected status against the image from 2.1 with an empty directory `$T/pg` outside the repository: `podman run -d --name f1-specs --userns=keep-id:uid=1000,gid=1000 -p 127.0.0.1:18945:8080 -e PASSPHRASE=p -v "$T/pg:/app/playground:z" f1-specs:latest`, then `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18945/api/ws` prints `404`. `podman exec f1-specs ls /app` lists `themes` and `scripts`. Remove the container and the image.
- [x] 3.2 Archive this change on trial in a scratch clone that contains the edits: `openspec archive correct-outdated-specs --yes`, then `openspec validate --all --strict` passes there. In that clone, `grep -niE 'rust|cargo|state-patches|\b113\b|StatusBar|tests/reader' openspec/specs/{containerization,gitignore-config,frontend-tests,vue-frontend-tests,test-infrastructure}/spec.md` prints nothing, and the "Acceptance Criteria" match `design.md`. Delete the clone.

## Workflow follow-up

- The archive applies the deltas of the six specs.
