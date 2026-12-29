# Tasks

Start after `fix-foreign-file-and-directory-errors` is merged. Follow `design.md`. Run commands from the repository root after `bun install --frozen-lockfile`. `$T` is a new, empty directory outside the repository. Commit with a Conventional Commit message (`git commit -s`), including the ticked boxes. Never read or write `playground/` or `.env` of the original checkout, and never run `scripts/podman-build-run.sh`.

## 1. Rules

- [x] 1.1 Change `linter.rules` in `biome.json`. Verify that `bun run lint` exits non-zero with 11 errors, ten `noPrototypeBuiltins` and one `noUnusedVariables`.
- [x] 1.2 Fix the findings. Verify that `bun run lint` exits 0 and that `git grep -n 'hasOwnProperty.call' -- '*.ts' '*.js'` prints nothing.
- [x] 1.3 Create an untracked file `zz-probe.ts` in the repository root:

  ```ts
  export const loose: any = 1;
  let once = 1;
  var old = once;
  export function has(value: object): boolean {
    const unused = 1;
    return value.hasOwnProperty(String(old));
  }
  ```

  Verify that `bun run lint` exits non-zero and names `noExplicitAny`, `useConst`, `noVar`, `noUnusedVariables` and `noPrototypeBuiltins`. Delete the file.

## 2. Acceptance

- [x] 2.1 `bun run typecheck && bun run build:reader && bun run test:coverage && bun run fmt:check && bun run lint` passes.
- [x] 2.2 Check the changed runtime code in a container: `podman build -t f1-lint:latest .`, `mkdir -p "$T/pg"`, then `podman run -d --name f1-lint --userns=keep-id:uid=1000,gid=1000 -p 127.0.0.1:18943:8080 -e PASSPHRASE=p -v "$T/pg:/app/playground:z" f1-lint:latest`. With the header `X-Passphrase: p`:
  - `POST /api/stories/s/n/init` answers 201.
  - `PUT /api/s/n/config` with the JSON body `{"model":"m","reasoningEffort":"low","other":1}` answers 200 with `{"model":"m","reasoningEffort":"low"}`.
  - `GET /plugins/reading-progress/frontend.js` answers 200, and the text does not contain `resizeCount`.
  - `podman logs f1-lint` shows no `ERROR`.

  Remove the container and the image afterwards.
