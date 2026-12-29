# Spec Delta

## MODIFIED Requirements

### Requirement: Operator Documentation

The repository SHALL ship operator documentation: `helm/heart-reverie/README.md` (English) covering installation, the values surface, the single-replica caveat, the credential-handling recommendation order (`secret.existingSecret` → `--set-file` → `--set`), and the two ingress recipes; `docs/self-host/helm.md` (Traditional Chinese, matching existing `docs/*.md` style) covering the same material; and a Helm subsection in the root `README.md` that links to the published page of that guide.

#### Scenario: chart README contains the prescribed sections
- **WHEN** an operator opens `helm/heart-reverie/README.md`
- **THEN** the document contains sections titled (or equivalent) "Installation", "Values", "Single-replica only", and "Ingress examples", AND mentions both `secret.existingSecret` and `--set-file` as preferred mechanisms for supplying `LLM_API_KEY` and `PASSPHRASE`

#### Scenario: zh-TW deployment guide exists
- **WHEN** an operator opens `docs/self-host/helm.md`
- **THEN** the file exists and the prose is in Traditional Chinese

#### Scenario: root README links to the chart docs
- **WHEN** an operator opens the repository's root `README.md`
- **THEN** there is a Helm subsection that links to the published page of `docs/self-host/helm.md`
