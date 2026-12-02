import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

const { GITHUB_REPOSITORY: repo, SOURCE_RUN: runId } = process.env;
if (!repo || !/^\d+$/.test(runId ?? '')) throw new Error('Expected a GitHub Actions run ID');
const command = (name, args) => execFileSync(name, args, { encoding: 'utf8' }).trim();
const runPath = 'repos/' + repo + '/actions/runs/' + runId;
const api = (path) => JSON.parse(command('gh', ['api', path]));
const run = api(runPath);
const tag = run.head_branch;
const sha = run.head_sha;
if (
  run.repository.full_name !== repo ||
  run.head_repository?.full_name !== repo ||
  run.event !== 'push' ||
  run.path !== '.github/workflows/release.yml' ||
  run.status !== 'completed' ||
  !/^v(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(tag) ||
  !/^[a-f0-9]{40}$/.test(sha)
)
  throw new Error('Expected a completed stable tag push in this repository');
const version = tag.slice(1);
if (version.split('.').some((part) => Number(part) > 65535))
  throw new Error('Invalid Chrome version');
const git = (...args) => command('git', args);
if (git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}') !== sha)
  throw new Error('Tag no longer identifies the tested commit');
git('merge-base', '--is-ancestor', sha, 'refs/remotes/origin/main');
if (JSON.parse(git('show', sha + ':public/manifest.json')).version !== version)
  throw new Error('Tag and extension versions differ');
if (git('show', sha + ':src/update-key.ts') !== readFileSync('src/update-key.ts', 'utf8').trim())
  throw new Error('Tagged extension uses a different signing key');

const { jobs, total_count } = api(runPath + '/jobs?filter=latest&per_page=100');
const conclusion = (name) => jobs.find((job) => job.name === name)?.conclusion;
const checks = ['source', 'test (windows-latest)', 'test (macos-latest)'];
// The original tag workflow also signed after the required checks. A failed signing step is retryable.
if (
  jobs.length !== total_count ||
  checks.some((name) => conclusion(name) !== 'success') ||
  jobs.some((job) => job.name !== 'publish' && job.conclusion !== 'success') ||
  !(
    run.conclusion === 'success' ||
    (run.conclusion === 'failure' && conclusion('publish') === 'failure')
  )
)
  throw new Error('Tagged source and both browser checks must succeed before signing');
const { artifacts } = api(runPath + '/artifacts?name=tested-package');
if (artifacts.length !== 1 || artifacts[0].expired || artifacts[0].name !== 'tested-package')
  throw new Error('A single unexpired tested package is required');

appendFileSync(
  process.env.GITHUB_OUTPUT,
  'tag=' + tag + '\nversion=' + version + '\nrun_id=' + runId + '\n',
);
console.log('Verified ' + tag + ' at ' + sha + ' from run ' + runId);
