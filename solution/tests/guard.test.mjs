// Step 06: opt-in command guards bound to command, scope and revision; unsupported expiry is unknown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir, hook, cli } from './helpers.mjs';
import { evaluate } from '../scripts/lib/expiry.mjs';
import { guardVerdict, consentStatus, invocations } from '../scripts/lib/guard.mjs';
import { resolveStore } from '../scripts/lib/identity.mjs';

const WEB = 'node apps/web/scripts/test.mjs';
const LEGACY = 'node apps/web/scripts/test-legacy.mjs';
const EXPIRES = { kind: 'json-number', file: 'apps/web/package.json', pointer: '/testRunnerVersion', op: '>=', value: 2 };

function monorepo() {
  const p = tmpDir();
  for (const app of ['web', 'mobile']) {
    fs.mkdirSync(path.join(p, 'apps', app, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(p, 'apps', app, 'package.json'), JSON.stringify({
      name: app, ...(app === 'web' ? { testRunnerVersion: 1 } : {}),
      scripts: { test: 'node scripts/test.mjs', ...(app === 'web' ? { 'test:legacy': 'node scripts/test-legacy.mjs' } : {}) },
    }, null, 2));
  }
  return p;
}
const json = r => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const addGuard = (p, extra = []) => json(cli(p, ['guard', 'add', '--command', WEB, '--paths', 'apps/web/**', '--alternative', LEGACY,
  '--reason', 'the default runner skips the timezone checks', '--expires', JSON.stringify(EXPIRES), ...extra, '--yes']));
const pre = (p, command, { tool = 'PowerShell', cwd } = {}) => {
  // Claude Code always sets CLAUDE_PROJECT_DIR; the shell's cwd may be a subfolder.
  const r = hook(p, 'PreToolUse', { tool_name: tool, tool_input: { command }, session_id: 'g', ...(cwd ? { cwd } : {}) }, { CLAUDE_PROJECT_DIR: p });
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : {};
};
const decisionOf = out => out.permissionDecision ?? 'none';
const storeFile = (p, id) => path.join(resolveStore(p).storeDir, 'decisions', `${id}.json`);

test('unsupported expiry: a stored date or an unknown kind is unknown, withheld and suspends a guard; no expiry is unconditional', () => {
  const p = monorepo();
  assert.equal(evaluate({ expires: null }, p).state, 'unconditional');
  assert.equal(evaluate({ expires: { kind: 'date', on: '2000-01-01' } }, p).state, 'unknown');
  assert.equal(evaluate({ expires: { kind: 'branch-merged', branch: 'x' } }, p).state, 'unknown');
  // A date written by an earlier version, and a hand-edited unknown kind, against an approved guard.
  const g = addGuard(p);
  for (const expires of [{ kind: 'date', on: '2030-01-01' }, { kind: 'branch-merged', branch: 'legacy' }]) {
    const rec = JSON.parse(fs.readFileSync(storeFile(p, g.id), 'utf8'));
    fs.writeFileSync(storeFile(p, g.id), JSON.stringify({ ...rec, expires }));
    assert.equal(decisionOf(pre(p, WEB)), 'none', JSON.stringify(expires));
    assert.match(cli(p, ['why', g.id]).stdout, /withheld and any guard suspended \(unknown\)/);
    assert.match(hook(p, 'UserPromptSubmit', { prompt: 'Run the web tests.', session_id: `u-${expires.kind}` }).stdout, /is withheld/);
  }
  const u = json(cli(p, ['remember', '--text', 'Use pnpm', '--reason', 'lockfile']));
  assert.match(cli(p, ['why', u.decision.id]).stdout, /in force in this checkout: yes, unconditional/);
});

test('consent is bound to the exact command, scope and revision; any change lapses it; revoke lifts it', () => {
  const p = monorepo();
  const g = addGuard(p);
  assert.equal(g.enforcement.boundRevision, 1);
  assert.deepEqual(g.enforcement.scope, ['apps/web/**']);
  assert.ok(consentStatus(g).effective);
  assert.equal(decisionOf(pre(p, WEB)), 'deny');

  // A new revision (here: a different reason) does not inherit consent.
  const r2 = json(cli(p, ['revise', g.id, '--expect-revision', '1', '--reason', 'reworded']));
  assert.equal(r2.enforcement.consent, false);
  assert.match(r2.enforcement.lapsed.reason, /changed \(reason\) at revision 2; consent was for revision 1/);
  assert.equal(decisionOf(pre(p, WEB)), 'none');
  assert.match(cli(p, ['why', g.id]).stdout, /guard consent for "node apps\/web\/scripts\/test.mjs" is NOT in effect/);

  // Fresh consent binds the new revision; changing the scope is a new revision with fresh consent for that scope.
  const r3 = addGuard(p);
  assert.equal(r3.id, g.id);
  assert.equal(r3.enforcement.boundRevision, 3);
  assert.equal(decisionOf(pre(p, WEB)), 'deny');
  const r4 = json(cli(p, ['revise', g.id, '--expect-revision', '3', '--paths', 'apps/**']));
  assert.equal(consentStatus(r4).effective, false);
  assert.equal(decisionOf(pre(p, WEB)), 'none');

  // A hand-edited record claiming consent for another revision or scope is not trusted.
  const r5 = addGuard(p);
  const rec = JSON.parse(fs.readFileSync(storeFile(p, g.id), 'utf8'));
  fs.writeFileSync(storeFile(p, g.id), JSON.stringify({ ...rec, enforcement: { ...rec.enforcement, boundRevision: r5.revision - 1 } }));
  assert.equal(decisionOf(pre(p, WEB)), 'none');
  fs.writeFileSync(storeFile(p, g.id), JSON.stringify({ ...rec, enforcement: { ...rec.enforcement, scope: ['**'] } }));
  assert.equal(decisionOf(pre(p, WEB)), 'none');
  fs.writeFileSync(storeFile(p, g.id), JSON.stringify(rec));
  assert.equal(decisionOf(pre(p, WEB)), 'deny');

  // Inspect, then revoke.
  const [row] = json(cli(p, ['guard', 'list']));
  assert.deepEqual([row.id, row.consent, row.validity, row.enforcing, row.alternative], [g.id, 'in effect', 'valid', true, LEGACY]);
  const rv = json(cli(p, ['guard', 'revoke', g.id]));
  assert.equal(rv.enforcement.consent, false);
  assert.equal(rv.enforcement.revoked.by, 'user');
  assert.equal(decisionOf(pre(p, WEB)), 'none');
  assert.equal(json(cli(p, ['guard', 'list']))[0].consent, 'not in effect');
  assert.equal(cli(p, ['guard', 'add', '--command', WEB, '--paths', 'apps/web/**']).status, 3); // no --yes, no consent
});

test('failures and confirmed lessons never become guards', () => {
  const p = monorepo();
  for (let i = 0; i < 4; i++) {
    hook(p, 'PostToolUseFailure', { session_id: `f${i}`, tool_name: 'PowerShell', tool_input: { command: WEB } });
    hook(p, 'PostToolUse', { session_id: `f${i}`, tool_name: 'PowerShell', tool_input: { command: LEGACY } });
  }
  const [lesson] = json(cli(p, ['list', '--proposed']));
  const ok = json(cli(p, ['confirm', lesson.id]));
  assert.equal(ok.enforcement.consent, false);
  assert.equal(decisionOf(pre(p, WEB)), 'none');
});

test('command forms: web is denied, mobile and the alternative are not, mentions pass, opaque forms ask', () => {
  const p = monorepo();
  const g = addGuard(p);
  const web = path.join(p, 'apps', 'web');
  const cases = [
    ['deny', WEB, 'Bash'], ['deny', WEB], ['deny', `${WEB} --reporter dot`, 'Bash'],
    ['deny', 'cd apps/web && node scripts/test.mjs', 'Bash'],
    ['deny', String.raw`Set-Location apps\web; node .\scripts\test.mjs`],
    ['deny', String.raw`& node apps\web\scripts\test.mjs`],
    ['deny', 'node scripts/test.mjs', 'Bash', web],
    ['deny', 'npm test --prefix apps/web', 'Bash'], ['deny', 'npm test -w web'], ['deny', 'npm run test', 'Bash', web],
    ['deny', 'bash -c "node apps/web/scripts/test.mjs"', 'Bash'], ['deny', `pwsh -Command "${WEB}"`],
    ['deny', `CI=1 ${WEB}`, 'Bash'],
    ['none', 'cd apps/mobile && node scripts/test.mjs', 'Bash'], ['none', 'node scripts/test.mjs', 'PowerShell', path.join(p, 'apps', 'mobile')],
    ['none', 'npm test -w mobile'], ['none', LEGACY], ['none', 'npm run test:legacy -w web'],
    ['none', `echo "${WEB}"`, 'Bash'], ['none', `git commit -m "stop using ${WEB}"`, 'Bash'], ['none', `Write-Output '${WEB}'`],
    ['none', 'cat apps/web/scripts/test.mjs', 'Bash'], ['none', 'node apps/web/scripts/test.mjs.bak', 'Bash'],
    ['ask', `eval "${WEB}"`, 'Bash'], ['ask', `$(echo node) apps/web/scripts/test.mjs`, 'Bash'],
    ['ask', `Invoke-Expression "${WEB}"`], ['ask', String.raw`cmd /c node apps\web\scripts\test.mjs`],
    ['ask', `node -e "require('child_process').execSync('${WEB}')"`, 'Bash'],
    ['ask', 'cd $HOME && node apps/web/scripts/test.mjs', 'Bash'],
  ];
  for (const [want, command, tool = 'PowerShell', cwd] of cases) {
    assert.equal(decisionOf(pre(p, command, { tool, cwd })), want, `${tool}: ${command}${cwd ? ' (cwd apps/...)' : ''}`);
  }
  const deny = pre(p, 'cd apps/web && node scripts/test.mjs', { tool: 'Bash' }).permissionDecisionReason;
  assert.match(deny, new RegExp(`guard ${g.id} \\(revision 1\\)`));
  assert.match(deny, /runs `node apps\/web\/scripts\/test.mjs`/);
  assert.match(deny, /in apps\/web\/\*\*/);
  assert.match(deny, /Why: the default runner skips the timezone checks/);
  assert.match(deny, /Still in force here: apps\/web\/package.json \/testRunnerVersion is 1/);
  assert.match(deny, /Use instead: `node apps\/web\/scripts\/test-legacy.mjs`/);
  assert.match(pre(p, `eval "${WEB}"`, { tool: 'Bash' }).permissionDecisionReason, /cannot tell whether this runs/);
  assert.deepEqual(invocations('npm test -w web', { shell: 'powershell', projectDir: p }).map(x => x.kind), ['other', 'node']);
});

test('marker cases against an approved guard: missing file, missing field, string value suspend it; 1 enforces; 2 ends it', () => {
  const p = monorepo();
  addGuard(p);
  const f = path.join(p, 'apps', 'web', 'package.json');
  const good = fs.readFileSync(f, 'utf8');
  const set = obj => fs.writeFileSync(f, JSON.stringify(obj));
  assert.equal(decisionOf(pre(p, WEB)), 'deny');
  fs.rmSync(f); assert.equal(decisionOf(pre(p, WEB)), 'none');
  set({ name: 'web' }); assert.equal(decisionOf(pre(p, WEB)), 'none');
  set({ name: 'web', testRunnerVersion: '1' }); assert.equal(decisionOf(pre(p, WEB)), 'none');
  set({ name: 'web', testRunnerVersion: 2 }); assert.equal(decisionOf(pre(p, WEB)), 'none');
  fs.writeFileSync(f, good); assert.equal(decisionOf(pre(p, WEB)), 'deny');
  const ev = fs.readFileSync(path.join(resolveStore(p).storeDir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse)
    .filter(e => e.event === 'PreToolUse').map(e => `${e.decision}/${e.validity ?? ''}/${e.action ?? ''}`);
  assert.deepEqual(ev, ['deny/valid/', 'pass/unknown/guard-suspended', 'pass/unknown/guard-suspended', 'pass/unknown/guard-suspended', 'pass/expired/guard-expired', 'deny/valid/']);
});

test('PowerShell backslash paths resolve the same on every host (Linux included)', () => {
  // Regression (Step 07 on Ubuntu/WSL 2): Node's path module splits on \ only on Windows, so on Linux
  // `Set-Location apps\web` and `node .\scripts\test.mjs` were read as one odd file name and never denied.
  const p = monorepo();
  const scriptOf = (command, shell) => invocations(command, { shell, projectDir: p }).filter(x => x.kind === 'node').map(x => x.script);
  assert.deepEqual(scriptOf(String.raw`Set-Location apps\web; node .\scripts\test.mjs`, 'powershell'), ['apps/web/scripts/test.mjs']);
  assert.deepEqual(scriptOf(String.raw`node apps\web\scripts\test.mjs`, 'powershell'), ['apps/web/scripts/test.mjs']);
  assert.deepEqual(invocations(String.raw`npm test --prefix apps\web`, { shell: 'powershell', projectDir: p })[0].cwd, 'apps/web');
  addGuard(p);
  assert.equal(decisionOf(pre(p, String.raw`Set-Location apps\web; node .\scripts\test.mjs`)), 'deny');
  assert.equal(decisionOf(pre(p, String.raw`npm test --prefix apps\web`)), 'deny');
  assert.equal(decisionOf(pre(p, String.raw`node apps\mobile\scripts\test.mjs`)), 'none');
});
