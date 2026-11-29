# Design

## Context

`.github/workflows/docker-publish-latest.yaml` builds AMD64 and ARM64 platform images in `build`. `merge` publishes the core manifest to GHCR, Docker Hub, and Quay and attests it. Its `get_digest` step currently looks up the GHCR `latest` tag and emits a step output, but `merge` does not expose a job output. `dispatch-forgejo-plugins` sends the webhook after `merge`. The local Docker setup action generates core image metadata and logs in to all three registries unconditionally. The core checkout already has a tracked `plugins/` directory.

## Goals / Non-Goals

Keep `build` and the core `merge` publish and attest targets. Add the one dependency edge from `plugins` to `merge` and give `plugins` the exact digest from the publishing run. Match “External job contract” in the sibling `move-plugins-ci-to-core-workflow` design. This is a single core-repository implementation against a public upstream checkout fetched at runtime.

Leave `.github/workflows/release.yaml`, `.github/workflows/ci.yaml`, both projects' `Containerfile` and Deno configuration, plugin source, README, and Docsify unchanged. No release-tag publishing for plugins, extra architectures, plugin push/PR triggers, Codecov upload for plugins, or Forgejo compatibility path.

## Decisions

### Take the digest from the manifest write

Add `--metadata-file "$RUNNER_TEMP/core-manifest.json"` to the existing `docker buildx imagetools create` invocation. Keep `get_digest` and replace its tag lookup with the following extraction. It validates the raw JSON value before Bash command substitution can strip trailing newlines.

```bash
jq -er '."containerimage.descriptor".digest | strings | select(length == 71 and test("^sha256:[0-9a-f]{64}$"))' \
  "$RUNNER_TEMP/core-manifest.json"
```

Fail the step if extraction fails. Write `manifest_digest=<value>` to `$GITHUB_OUTPUT`, keep all three existing attestation steps consuming that step output, and add `jobs.merge.outputs.manifest_digest: ${{ steps.get_digest.outputs.manifest_digest }}`. The manifest write supplies the descriptor for this run even if another run later updates `latest`. Looking up `latest` after a write cannot distinguish concurrent writes. Keep `merge.needs: build`.

### Reuse the core setup action with a Quay-only mode

In `.github/workflows/docker-reused-setup-steps/action.yaml`, add optional string input `quay-only` defaulting to `'false'`. With `${{ inputs.quay-only != 'true' }}` on the Docker metadata, Docker Hub login, and GHCR login steps, omit those three steps in Quay-only mode. Leave Buildx and Quay login unconditional and their positions unchanged. Mark `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, and `tag` optional in metadata and document that they apply in the default core mode. Keep the two Quay inputs required. Core `build`, `merge`, `docker-build`, and `docker-merge` still pass their existing arguments; their calls, metadata, outputs, and registry logins stay the same. Plugin tags come from an explicit build input, so the plugin job does not depend on the core image metadata outputs.

### External job contract

Replace `dispatch-forgejo-plugins` with `jobs.plugins` on `ubuntu-latest`, `needs: merge`, normal GitHub Actions success gating, and job permissions `contents: read`. Use the following steps in order. Keep the core checkout at workspace root for the local action.

1. `Validate core digest` (`id: validate_digest`): Set `env.CORE_DIGEST: ${{ needs.merge.outputs.manifest_digest }}`. In `shell: bash`, reject an empty or noncanonical SHA-256 digest using `[[ "$CORE_DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]]`; on a mismatch, emit an error to stderr and exit 1. Pass the expression via `env` so it does not become shell source. No fallback tag or registry lookup.
2. `Checkout core`: `actions/checkout@v6` with `persist-credentials: false`. `Clone plugins` (`id: clone_plugins`): with `working-directory: ${{ runner.temp }}` and `shell: bash`, run `git clone --branch master --single-branch https://gitgud.io/jim60105/HeartReverie_Plugins.git plugins`. GitGud project `53593` is public. No clone secret, credential, or second fetch. The temporary directory keeps the clone separate from the core checkout's tracked `plugins/`.
3. `Setup Deno`: `denoland/setup-deno@v2` with `deno-version: '2.8.0'`. `Check plugins` (`id: check_plugins`): set `working-directory: ${{ runner.temp }}/plugins` and `shell: bash`. Run the five commands below in one `run` block, one per line. GitHub's explicit Bash shell runs with `-e -o pipefail`. No `if` or `continue-on-error` override may bypass the failure for later steps.

   ```text
   deno task test
   deno task test:coverage
   deno task coverage:gate
   deno fmt --check
   deno lint
   ```

4. `Export checked plugins` (`id: export_plugins`): with `working-directory: ${{ runner.temp }}` and `shell: bash`, allocate `export_dir=$(mktemp -d "$RUNNER_TEMP/plugins-export.XXXXXX")`, then run `git -C plugins archive HEAD | tar -xf - -C "$export_dir"`. Write `path=<absolute export path>` to `$GITHUB_OUTPUT` after extraction. The checkout that ran the gates supplies the committed files; history and the gates' working-tree output never enter the context. Use the export, since the plugin `Containerfile` copies the full context into `/app/external-plugins/`.
5. `Setup Docker`: use `./.github/workflows/docker-reused-setup-steps` with `quay-only: 'true'`, `QUAY_USERNAME: ${{ secrets.QUAY_USERNAME }}`, and `QUAY_TOKEN: ${{ secrets.QUAY_TOKEN }}`. The GHCR base is pulled anonymously. `Build and publish plugins` (`id: push_plugins`): use `docker/build-push-action@v7` with the exact inputs below. On this repository `github.repository_owner` is `jim60105`, so the destination matches the sibling contract. `RELEASE` is image metadata. Provenance and SBOM can add attestation manifests; Linux AMD64 remains the only runnable platform.

   ```yaml
   context: ${{ steps.export_plugins.outputs.path }}
   file: ${{ steps.export_plugins.outputs.path }}/Containerfile
   push: true
   platforms: linux/amd64
   tags: quay.io/${{ github.repository_owner }}/heartreverie_plugins:latest
   build-args: |
     BASE_IMAGE=ghcr.io/jim60105/heartreverie@${{ needs.merge.outputs.manifest_digest }}
     VERSION=latest
     RELEASE=${{ github.run_number }}
   provenance: true
   sbom: true
   ```

Delete the old dispatch job and its references to Forgejo settings. A plugin failure is visible as a failed downstream job and may turn the workflow run red. There is no reverse dependency, cleanup of core tags, or rollback of the completed core publication.

### Capability scope

Only `ci-latest-publish-webhook-dispatch` changes. The baseline contains five Forgejo requirements. `containerization` and `container-file-permissions` cover core image construction and runtime permissions, which this does not change. The existing core CI coverage workflow and its Codecov upload still satisfy `ci-coverage-codecov-upload`. Core `coverage-quality-gate` and `code-style-tooling` still apply as written to the core project, so plugin gates do not require a delta there either.

## Risks / Trade-offs

- A GitGud outage or a failing plugin gate makes the downstream job red. Core publication completes first.
- The Codeberg publisher and the GitHub job write the same Quay tag. The maintainer disables Codeberg publishing and clears its queue before deployment.
- GitGud `master` is the source of executable test and build code for this job. Treat it as a trusted upstream. A read-only GitHub token, no persisted checkout token, and delayed Quay login limit incidental credential access; they are not a sandbox for untrusted plugin code.

## Migration Plan

1. Before disabling Codeberg publishing, the maintainer checks in Quay that the account behind the core `QUAY_USERNAME` and `QUAY_TOKEN` has write access to `jim60105/heartreverie_plugins`. Resolve any access gap before cutover. Then disable Codeberg publishing triggers, including manual/API dispatch, and drain or cancel queued and running publishers. Landing on `master` can start the first run automatically.
2. Land the core change and verify a core `latest` run before the sibling cutover lands. A maintainer can run `workflow_dispatch` on `master` after disabling the old publisher. Check the completed core manifest and attestations, the `plugins` job's same-run `BASE_IMAGE` digest and ordered gates, and the single Quay tag with AMD64, provenance, and SBOM. This production verification is a manual follow-up, separate from local acceptance.
3. The maintainer removes the unused GitHub repository secret `FORGEJO_API_TOKEN` and variables `FORGEJO_BASE_URL`, `FORGEJO_PLUGINS_REPO`, `FORGEJO_PLUGINS_WORKFLOW`, and `FORGEJO_PLUGINS_REF`. Do not change repository settings in code. Coordinate the subsequent sibling GitGud cutover and verification with its maintainer.

### Archive-time wording review

At archive, keep `openspec/specs/ci-latest-publish-webhook-dispatch/spec.md` at its existing path and replace the title with `# Latest Publish Plugins Image`. Replace its Purpose with “Build and publish the plugins image to Quay after core latest publication, using the exact core manifest digest produced by that workflow run.” The archive maintainer reviews those lines for wording and scope, applies the requirement delta, and strictly validates the resulting spec with `openspec validate ci-latest-publish-webhook-dispatch --type spec --strict`. This is editorial work at archive time, outside the proposal and implementation patches.
