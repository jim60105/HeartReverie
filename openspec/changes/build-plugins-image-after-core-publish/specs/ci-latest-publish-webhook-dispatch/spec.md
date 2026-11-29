# Latest Publish Plugins Image Delta

## ADDED Requirements

### Requirement: Plugin publishing depends on successful core latest publication

The core `latest` workflow SHALL use a `plugins` job with `needs: merge` in place of the Forgejo dispatch job.

#### Scenario: Core publish succeeds

- **WHEN** `merge` completes its manifest publication and attestations successfully
- **THEN** `plugins` is eligible to run after `merge`

#### Scenario: Core publish does not succeed

- **WHEN** `merge` fails or is skipped
- **THEN** `plugins` is skipped

#### Scenario: Legacy dispatch is retired

- **WHEN** `.github/workflows/docker-publish-latest.yaml` is parsed
- **THEN** the dispatch job and references to `FORGEJO_*` secrets and variables are absent

### Requirement: Plugin build pins the base to this run's manifest digest

The `merge` job SHALL expose the digest emitted by this run's manifest write as `manifest_digest`. The `plugins` job SHALL use that output as its sole source for `BASE_IMAGE` and reject missing or malformed values before building.

#### Scenario: Manifest digest is valid

- **WHEN** `needs.merge.outputs.manifest_digest` supplies a `sha256:` digest with 64 lowercase hexadecimal digits
- **THEN** the build sets `BASE_IMAGE` to `ghcr.io/jim60105/heartreverie@<digest>` using that value

#### Scenario: Manifest digest is missing or malformed

- **WHEN** the output is absent, empty, or fails the digest format check
- **THEN** the `plugins` job fails before building or publishing
- **AND** it never resolves or uses a mutable base tag as fallback

### Requirement: Plugin source is cloned anonymously from GitGud

The `plugins` job SHALL clone the public GitGud plugin repository from `master` without credentials and retain the core checkout for the local setup action.

#### Scenario: Plugin source is fetched

- **WHEN** `plugins` clones the source
- **THEN** it runs `git clone --branch master --single-branch https://gitgud.io/jim60105/HeartReverie_Plugins.git plugins` outside the core checkout
- **AND** it uses that checkout for both checking and export without fetching the branch again

### Requirement: Plugin checks gate the exported build context

The `plugins` job SHALL run the ordered Deno gates before publication and build from a clean archive of the checked commit.

#### Scenario: Checks and export succeed

- **WHEN** the plugin checkout is ready
- **THEN** the job uses Deno `2.8.0` and runs `deno task test`, `deno task test:coverage`, `deno task coverage:gate`, `deno fmt --check`, and `deno lint` in `plugins/` in that order
- **AND** it extracts `git -C plugins archive HEAD` into a clean directory and uses that directory as the context and its `Containerfile` as the build recipe
- **AND** repository history, generated coverage, and dependencies installed by the gates are excluded from that context

#### Scenario: A plugin check fails

- **WHEN** any Deno gate exits nonzero
- **THEN** the job fails and no later gate, export, or publish step runs

### Requirement: Plugin publication uses Quay for one AMD64 latest tag

The `plugins` job SHALL publish one Linux AMD64 `latest` tag to Quay with provenance and SBOM, using the core repository's Quay credentials.

#### Scenario: Plugin build and push run

- **WHEN** all gates pass and the export is ready
- **THEN** the job logs in only to `quay.io` using `QUAY_USERNAME` and `QUAY_TOKEN`
- **AND** it builds for `linux/amd64` with `VERSION=latest` and `RELEASE=${{ github.run_number }}`
- **AND** it enables provenance and SBOM and pushes only `quay.io/${{ github.repository_owner }}/heartreverie_plugins:latest`

### Requirement: Plugin failure leaves core publication intact

The `plugins` job SHALL surface its failure without making `merge` depend on its result or altering the core image publication.

#### Scenario: Downstream plugin work fails

- **WHEN** `plugins` fails after `merge` succeeds
- **THEN** `plugins` reports failure while `merge` stays successful
- **AND** the workflow neither undoes nor blocks the completed core manifest publication or attestations

## REMOVED Requirements

### Requirement: Latest publish workflow SHALL dispatch Forgejo only after successful publish completion

**Reason**: GitGud has no runners and the core workflow builds plugins itself.
**Migration**: Observe the `plugins` job after `merge` in the core `latest` workflow.

### Requirement: Dispatch request SHALL include required Forgejo API fields and latest-tag metadata

**Reason**: There is no dispatch request in the new workflow.
**Migration**: Obtain run and job information from GitHub Actions and image build metadata from `RELEASE` and the attestations.

### Requirement: Dispatch endpoint and authentication SHALL be externally configured

**Reason**: The Forgejo endpoint and token are unused.
**Migration**: Remove the obsolete settings from the core GitHub repository manually. Keep the Quay settings for image publishing.

### Requirement: Downstream Forgejo workflow contract SHALL be verified

**Reason**: The workflow no longer invokes a downstream Forgejo workflow.
**Migration**: Verify the core `plugins` job and its image output.

### Requirement: Dispatch failures SHALL fail the webhook-dispatch job explicitly

**Reason**: There is no webhook response to evaluate.
**Migration**: Use the `plugins` job status and logs to diagnose downstream failures.
