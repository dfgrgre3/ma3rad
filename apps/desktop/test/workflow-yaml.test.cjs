const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

test('release workflow and CI workflow validation step are valid', () => {
  const repoRoot = path.resolve(__dirname, '..', '..', '..');
  const appRoot = path.resolve(__dirname, '..');
  const workflowDirectory = path.join(repoRoot, '.github', 'workflows');
  const releaseWorkflow = yaml.load(
    fs.readFileSync(path.join(workflowDirectory, 'release-windows.yml'), 'utf8')
  );
  const ciWorkflow = yaml.load(
    fs.readFileSync(path.join(workflowDirectory, 'ci.yml'), 'utf8')
  );
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')
  );

  assert.ok(releaseWorkflow && typeof releaseWorkflow === 'object');
  assert.ok(ciWorkflow && typeof ciWorkflow === 'object');
  assert.equal(packageJson.engines.node, '24.16.0');
  const releaseSteps = releaseWorkflow.jobs?.publish?.steps;
  const ciJobs = Object.values(ciWorkflow.jobs || {});
  const ciSteps = ciWorkflow.jobs?.['windows-verify']?.steps;
  assert.ok(Array.isArray(releaseSteps));
  assert.ok(Array.isArray(ciSteps));
  assert.deepEqual(
    ciJobs.flatMap((job) => job.steps
      .filter((step) => step.uses?.startsWith('actions/setup-node@'))
      .map((step) => step.with?.['node-version'])),
    ['24.16.0', '24.16.0']
  );
  assert.equal(
    releaseSteps.find((step) => step.uses?.startsWith('actions/setup-node@'))?.with?.['node-version'],
    '24.16.0'
  );
  const versionCheck = releaseSteps.find((step) => step.name === 'Verify tag matches package version');
  assert.ok(versionCheck?.run.includes('package.json version'));
  assert.ok(ciSteps.some((step) => step.name === 'Validate release workflow YAML'));
});
