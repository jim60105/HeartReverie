# Proposal

## Why

GitGud hosts the plugins and provides no CI runners. The core `latest` workflow will run the plugin checks and publish the plugin image against the manifest it just published.

## What Changes

- **BREAKING**: Replace the Forgejo dispatch job with `plugins`, a GitHub Actions job that runs after `merge` succeeds. Retire the workflow's Forgejo configuration. Removing the unused repository settings is a maintainer action.
- Clone public GitGud `master` anonymously, run the five existing Deno gates, and build from a clean export of the checked commit.
- Push only the Linux AMD64 `latest` plugin image to Quay with provenance and SBOM. Pin the core base to this run's manifest digest. Plugin failure leaves the completed core publication in place.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ci-latest-publish-webhook-dispatch`: Replace the legacy dispatch requirements with requirements for the dependent plugin build and publication.

## Impact

Implementation changes `.github/workflows/docker-publish-latest.yaml` and its local Docker setup action. The core release workflow, source trees, container recipes, and core Codecov pipeline stay unchanged. The archive-time title and Purpose are human-reviewed under “Archive-time wording review” in `design.md`.

## Batch:

This change has no change prerequisite. The downstream `move-plugins-ci-to-core-workflow` change has `depends-on: build-plugins-image-after-core-publish` for production rollout. The changes edit separate repositories and have no file conflicts. They publish to the same Quay tag, so the maintainer disables the old publisher and drains or cancels its runs before the first production push from the core job.
