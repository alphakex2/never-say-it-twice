// Step 08: scope and portability where regressions are plausible. Parser and hook-level tests (no Claude host):
// paths with spaces, shell-specific quoting and escapes, a project opened through a symlink, linked worktrees with
// spaces, nested repositories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir, cli, hook, git } from './helpers.mjs';
import { guardVerdict } from '../scripts/lib/guard.mjs';
import { findPackages, packagesInCommand, packagesInPrompt } from '../scripts/lib/recall.mjs';
import { lessonScope, mainSegment } from '../scripts/lib/lessons.mjs';

const json = r => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
function repo(root, apps = ['web', 'mobile']) {
  for (const a of apps) {
    fs.mkdirSync(path.join(root, 'apps', a, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'apps', a, 'package.json'), JSON.stringify({ name: a.replace(/^my /, ''), scripts: { test: 'node scripts/test.mjs' } }));
  }
  git(root, 'init', '-q');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'init');
  return root;
}
const pre = (projectEnv, cwd, command, tool = 'Bash') => {
  const r = hook(cwd, 'PreToolUse', { cwd, tool_name: tool, tool_input: { command } }, { CLAUDE_PROJECT_DIR: projectEnv });
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision ?? 'context' : 'none';
};

test('paths with spaces: the guard resolves every documented form, in Bash and PowerShell, and nothing else', () => {
  const p = path.join(tmpDir('nsit sp-'), 'my project');
  fs.mkdirSync(p);
  repo(p, ['my web', 'mobile']);
  const d = { id: 'd_aaaaaaaaaa', status: 'active', revision: 1, scope: { paths: ['apps/my web/**'] },
    enforcement: { consent: true, command: 'node "apps/my web/scripts/test.mjs"', scope: ['apps/my web/**'], boundRevision: 1, grantedBy: 'user', grantedAt: 'x' } };
  const v = (c, tool = 'Bash', cwdRel = '') => guardVerdict([d], { tool, command: c, cwdRel, projectDir: p })?.verdict ?? 'none';
  const cases = [
    ['deny', 'node "apps/my web/scripts/test.mjs"'], ['deny', "node 'apps/my web/scripts/test.mjs'"], ['deny', String.raw`node apps/my\ web/scripts/test.mjs`],
    ['deny', 'cd "apps/my web" && node scripts/test.mjs'], ['deny', "cd 'apps/my web'; node ./scripts/test.mjs"], ['deny', String.raw`cd apps/my\ web && npm test`],
    ['deny', `node "${p}/apps/my web/scripts/test.mjs"`], ['deny', `cd "${p}" && node "apps/my web/scripts/test.mjs"`],
    ['deny', String.raw`Set-Location 'apps\my web'; node .\scripts\test.mjs`, 'PowerShell'], ['deny', String.raw`& node "apps\my web\scripts\test.mjs"`, 'PowerShell'],
    ['deny', 'npm test -w web'], ['deny', 'npm test --prefix "apps/my web"'], ['deny', 'node scripts/test.mjs', 'Bash', 'apps/my web'],
    ['none', 'node "apps/mobile/scripts/test.mjs"'], ['none', 'node "apps/my web/scripts/test.mjs.bak"'], ['none', 'echo "node apps/my web/scripts/test.mjs"'],
    ['none', 'node apps/my web/scripts/test.mjs'],                 // unquoted: runs apps/my with arguments, not the guarded script
  ];
  for (const [want, c, tool, cwd] of cases) assert.equal(v(c, tool, cwd), want, `${tool ?? 'Bash'}: ${c}`);
});

test('recall and lessons read quoted and escaped paths the way the shell does', () => {
  // Regressions (Step 08): a lesson from `node "apps/my web/..."` was scoped to apps/** (every app), and
  // `cd apps/my\ web` was not seen as reaching the package, so deferred recall stayed silent.
  const p = path.join(tmpDir('nsit sp-'), 'proj');
  fs.mkdirSync(p);
  repo(p, ['my web', 'mobile']);
  const pk = findPackages(p);
  assert.deepEqual(packagesInCommand('node "apps/my web/scripts/test.mjs"', '', pk).map(x => x.dir), ['apps/my web']);
  assert.deepEqual(packagesInCommand(String.raw`cd apps/my\ web && npm test`, '', pk).map(x => x.dir), ['apps/my web']);
  assert.deepEqual(packagesInCommand('node apps/mobile/scripts/test.mjs', '', pk).map(x => x.dir), ['apps/mobile']);
  assert.deepEqual(packagesInPrompt('Run the web tests.', pk).map(x => x.dir), ['apps/my web']);
  assert.deepEqual(lessonScope(p, p, 'node "apps/my web/scripts/test.mjs" --runner legacy'), ['apps/my web/**']);
  assert.deepEqual(lessonScope(p, p, String.raw`node apps/my\ web/scripts/test.mjs --runner legacy`), ['apps/my web/**']);
  assert.deepEqual(lessonScope(p, p, String.raw`node 'apps\my web\scripts\test.mjs' --runner legacy`, 'powershell'), ['apps/my web/**']);
  assert.deepEqual(lessonScope(p, path.join(p, 'apps', 'my web'), 'node scripts/test.mjs --legacy'), ['apps/my web/**']);
  assert.equal(mainSegment('node "a;b.mjs" --x'), 'node "a;b.mjs" --x');
  assert.equal(mainSegment('cd "apps/my web" && node scripts/test.mjs'), 'node scripts/test.mjs');
});

test('a project opened through a symlink: the guard still denies from a subfolder and with absolute paths', () => {
  // Regression (Step 08): the store resolved to the real path while Claude's cwd and the command used the link's
  // spelling, so `node scripts/test.mjs` in apps/web (and the absolute form) passed.
  const base = tmpDir();
  const real = repo(path.join(base, 'real proj'));
  json(cli(real, ['guard', 'add', '--command', 'node apps/web/scripts/test.mjs', '--paths', 'apps/web/**', '--reason', 'r', '--yes']));
  const link = path.join(base, 'link');
  fs.symlinkSync(real, link, 'dir');
  assert.equal(pre(link, path.join(link, 'apps', 'web'), 'node scripts/test.mjs'), 'deny');
  assert.equal(pre(link, link, `node ${link}/apps/web/scripts/test.mjs`), 'deny');
  assert.equal(pre(link, link, `cd ${link}/apps/web && node scripts/test.mjs`), 'deny');
  assert.equal(pre(link, path.join(link, 'apps', 'mobile'), 'node scripts/test.mjs'), 'none');
  assert.equal(pre(real, path.join(real, 'apps', 'web'), 'node scripts/test.mjs'), 'deny');
});

test('linked worktree with spaces shares the store and the guard; a nested repository is its own project', () => {
  const base = tmpDir();
  const main = repo(path.join(base, 'main repo'));
  json(cli(main, ['guard', 'add', '--command', 'node apps/web/scripts/test.mjs', '--paths', 'apps/web/**', '--reason', 'r', '--yes']));
  const wt = path.join(base, 'wt two');
  git(main, 'worktree', 'add', '-q', wt, '-b', 'two');
  const where = json(cli(wt, ['where']));
  assert.equal(where.kind, 'worktree');
  assert.equal(where.decisions, 1);
  assert.equal(pre(wt, path.join(wt, 'apps', 'web'), 'node scripts/test.mjs'), 'deny');
  // Nested repository: its own store when Claude starts there; from the outer project, its apps/web is not ours.
  const nested = repo(path.join(main, 'vendor', 'lib'));
  assert.equal(json(cli(nested, ['where'])).decisions, 0);
  assert.equal(pre(main, path.join(nested, 'apps', 'web'), 'node scripts/test.mjs'), 'none');
  assert.equal(pre(main, main, 'cd vendor/lib/apps/web && node scripts/test.mjs'), 'none');
  assert.equal(pre(main, main, 'cd apps/web && node scripts/test.mjs'), 'deny');
});
