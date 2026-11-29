# Tasks

Implementation scope is one engineer-day and two files. Use the symbols and values in `design.md`. Do not change other workflows, source, container recipes, `deno.json`, or the baseline spec during implementation. Leave the local check below in this change rather than adding tooling or a CI job.

## 1. Prepare the publishing interfaces

- [ ] 1.1 In `.github/workflows/docker-publish-latest.yaml`, add the metadata file option to the `merge` manifest-create step, change `merge.steps.get_digest` to emit the validated descriptor digest from that file, and expose it as `jobs.merge.outputs.manifest_digest`. Preserve `merge.needs: build`, all publish destinations, and the three existing attestation consumers. The local check verifies the output link and runs `get_digest` against valid, missing, and malformed digest metadata.
- [ ] 1.2 In `.github/workflows/docker-reused-setup-steps/action.yaml`, add the `quay-only` input and gate the three named steps in “Reuse the core setup action with a Quay-only mode.” Leave Buildx, Quay login, and all core call sites in `docker-publish-latest.yaml` and `release.yaml` as described in design. The local check verifies the input default and which steps the mode skips.

## 2. Replace the downstream job

- [ ] 2.1 After 1.1 and 1.2, replace `jobs.dispatch-forgejo-plugins` with `jobs.plugins` in `.github/workflows/docker-publish-latest.yaml`. Implement the steps and `with` values in “External job contract,” retaining the root core checkout and using `${{ runner.temp }}` for the external checkout and export. Run the local check below. It verifies the job graph, validates both accepted and rejected digest cases, checks the gate order and default failure behavior, and runs export against a temporary Git checkout.

### Local acceptance

From the core repository root, use Deno, Bash, Git, `jq`, `tar`, and Python 3 with PyYAML. Both commands must exit zero. Deno formats the two changed YAML files via the repo's existing `fmt:check` task. The core `lint` task covers JS and TS, so this YAML-only patch has no Deno lint targets. The Python check parses the YAML, checks the workflow contract, and executes the declared digest and export scripts against temporary local inputs. It needs no runner, credentials, Docker daemon, or network.

```bash
deno task fmt:check .github/workflows/docker-publish-latest.yaml \
  .github/workflows/docker-reused-setup-steps/action.yaml
```

```bash
python3 - <<'PY'
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import yaml

workflows = Path('.github/workflows')
source = (workflows / 'docker-publish-latest.yaml').read_text()
assert 'FORGEJO_' not in source and '/dispatches' not in source
jobs = yaml.load(source, Loader=yaml.BaseLoader)['jobs']
assert set(jobs) == {'build', 'merge', 'plugins'}
merge, plugins = jobs['merge'], jobs['plugins']
assert merge['needs'] == 'build' and plugins['needs'] == 'merge'
assert plugins['permissions'] == {'contents': 'read'}
assert plugins['runs-on'] == 'ubuntu-latest'
assert 'strategy' not in plugins and 'if' not in plugins and 'continue-on-error' not in plugins
assert merge['outputs']['manifest_digest'] == '${{ steps.get_digest.outputs.manifest_digest }}'
merge_runs = [s['run'] for s in merge['steps'] if 'run' in s]
assert any('docker buildx imagetools create' in run and
           '--metadata-file "$RUNNER_TEMP/core-manifest.json"' in run for run in merge_runs)
attest = [s['with'] for s in merge['steps'] if s.get('uses') == 'actions/attest-build-provenance@v3']
assert len(attest) == 3
assert all(s['subject-digest'] == '${{ steps.get_digest.outputs.manifest_digest }}' for s in attest)
get_digest = next(s['run'] for s in merge['steps'] if s.get('id') == 'get_digest')
assert 'imagetools inspect' not in get_digest

setup_path = './.github/workflows/docker-reused-setup-steps'
action = yaml.load((workflows / 'docker-reused-setup-steps/action.yaml').read_text(),
                   Loader=yaml.BaseLoader)
assert action['inputs']['quay-only']['default'] == 'false'
condition = "${{ inputs.quay-only != 'true' }}"
for step in action['runs']['steps']:
    quay = step.get('with', {}).get('registry') == 'quay.io'
    if step['uses'] in ('docker/metadata-action@v6', 'docker/login-action@v4') and not quay:
        assert step['if'] == condition
    else:
        assert 'if' not in step
quay_steps = [s for s in action['runs']['steps'] if s.get('with', {}).get('registry') == 'quay.io']
assert len(quay_steps) == 1 and quay_steps[0]['uses'] == 'docker/login-action@v4'
assert quay_steps[0]['with']['username'] == '${{ inputs.QUAY_USERNAME }}'
assert quay_steps[0]['with']['password'] == '${{ inputs.QUAY_TOKEN }}'
assert any(s['uses'] == 'docker/setup-buildx-action@v4' for s in action['runs']['steps'])

validate, checkout, clone, deno, gates, export, setup, push = plugins['steps']
assert all('if' not in s and 'continue-on-error' not in s for s in plugins['steps'])
assert all(s['shell'] == 'bash' for s in (validate, clone, gates, export))
digest_expr = '${{ needs.merge.outputs.manifest_digest }}'
assert validate['id'] == 'validate_digest' and validate['env'] == {'CORE_DIGEST': digest_expr}
assert checkout['uses'] == 'actions/checkout@v6'
assert checkout['with'] == {'persist-credentials': 'false'}
runner_temp = '${{ runner.temp }}'
assert clone['working-directory'] == export['working-directory'] == runner_temp
assert clone['run'].strip() == (
    'git clone --branch master --single-branch https://gitgud.io/jim60105/HeartReverie_Plugins.git plugins'
)
assert 'env' not in clone
assert deno['uses'] == 'denoland/setup-deno@v2' and deno['with']['deno-version'] == '2.8.0'
assert gates['working-directory'] == runner_temp + '/plugins'
assert gates['run'].strip().splitlines() == [
    'deno task test', 'deno task test:coverage', 'deno task coverage:gate', 'deno fmt --check', 'deno lint',
]
assert export['id'] == 'export_plugins' and 'git -C plugins archive HEAD' in export['run']
assert setup['uses'] == setup_path and setup['with'] == {
    'quay-only': 'true', 'QUAY_USERNAME': '${{ secrets.QUAY_USERNAME }}',
    'QUAY_TOKEN': '${{ secrets.QUAY_TOKEN }}',
}
path = '${{ steps.export_plugins.outputs.path }}'
assert push['uses'] == 'docker/build-push-action@v7'
assert push['with'] == {
    'context': path, 'file': path + '/Containerfile', 'platforms': 'linux/amd64',
    'tags': 'quay.io/${{ github.repository_owner }}/heartreverie_plugins:latest',
    'build-args': ('BASE_IMAGE=ghcr.io/jim60105/heartreverie@' + digest_expr + '\n'
                   'VERSION=latest\nRELEASE=${{ github.run_number }}\n'),
    'push': 'true', 'provenance': 'true', 'sbom': 'true',
}


def run_shell(script, cwd, **env):
    return subprocess.run(['bash', '-eo', 'pipefail', '-c', script], cwd=cwd,
                          env={**os.environ, **env}, capture_output=True, text=True)


valid_digest = 'sha256:' + 'a' * 64
with TemporaryDirectory() as tmp:
    root = Path(tmp)
    output = root / 'output'
    metadata = root / 'core-manifest.json'
    metadata.write_text(json.dumps({'containerimage.descriptor': {'digest': valid_digest}}))
    result = run_shell(get_digest, root, RUNNER_TEMP=tmp, GITHUB_OUTPUT=str(output))
    assert result.returncode == 0, result.stderr
    assert output.read_text().splitlines() == ['manifest_digest=' + valid_digest]
    for bad_metadata in ({}, {'containerimage.descriptor': {'digest': valid_digest + '\n'}}):
        metadata.write_text(json.dumps(bad_metadata))
        assert run_shell(get_digest, root, RUNNER_TEMP=tmp, GITHUB_OUTPUT=str(output)).returncode != 0
        assert output.read_text().splitlines() == ['manifest_digest=' + valid_digest]

    result = run_shell(validate['run'], root, CORE_DIGEST=valid_digest)
    assert result.returncode == 0, result.stderr
    for bad in ('', 'latest', 'sha256:' + 'a' * 63, 'sha256:' + 'g' * 64, valid_digest + '\n'):
        result = run_shell(validate['run'], root, CORE_DIGEST=bad)
        assert result.returncode != 0 and result.stderr, repr(bad)

    repo = root / 'plugins'
    subprocess.run(['git', 'init', '-q', str(repo)], check=True)
    recipe = repo / 'Containerfile'
    recipe.write_text('FROM scratch\n')
    subprocess.run(['git', 'add', 'Containerfile'], cwd=repo, check=True)
    subprocess.run(['git', '-c', 'user.name=Acceptance', '-c', 'user.email=acceptance@example.invalid',
                    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
                    'commit', '-qm', 'Add tracked build recipe'], cwd=repo, check=True)
    recipe.write_text('FROM changed\n')
    (repo / 'coverage').mkdir()
    (repo / 'node_modules').mkdir()
    output.unlink()
    result = run_shell(export['run'], root, RUNNER_TEMP=tmp, GITHUB_OUTPUT=str(output))
    assert result.returncode == 0, result.stderr
    key, value = output.read_text().strip().split('=', 1)
    exported = Path(value)
    assert key == 'path' and exported.is_absolute() and exported.parent == root
    assert sorted(p.name for p in exported.iterdir()) == ['Containerfile']
    assert (exported / 'Containerfile').read_text() == 'FROM scratch\n'

print('Plugin publish workflow contract passed')
PY
```

## Workflow follow-up

- Confirm the core Quay account can write to `jim60105/heartreverie_plugins`. Then disable and drain or cancel the old Codeberg publisher before landing on `master`. The push trigger can start the new GitHub job immediately.
- A maintainer confirms a live core `latest` run with the checklist in `design.md`. This may be a manual `workflow_dispatch` on `master`. Record the result separately and complete the sibling rollout afterward.
- Have the repository maintainer remove the obsolete Forgejo secret and variables listed in `design.md`. Use the archive-time wording review when this change is archived.
