// Step 05: scoped recall and checkout-aware expiry (unit level; the real host runs are recorded separately).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir, hook, cli, git, grepTree } from './helpers.mjs';
import { evaluate } from '../scripts/lib/expiry.mjs';
import { findPackages, packagesInPrompt, packagesInCommand, operationsOf, scopeCovers } from '../scripts/lib/recall.mjs';
import { resolveStore } from '../scripts/lib/identity.mjs';

const EXPIRES = { kind: 'json-number', file: 'apps/web/package.json', pointer: '/testRunnerVersion', op: '>=', value: 2 };
const WEB_TEST = 'node apps/web/scripts/test.mjs';

function monorepo({ gitRepo = false } = {}) {
  const p = tmpDir();
  for (const app of ['web', 'mobile', 'api']) {
    fs.mkdirSync(path.join(p, 'apps', app, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(p, 'apps', app, 'package.json'), JSON.stringify({ name: app, ...(app === 'web' ? { testRunnerVersion: 1 } : {}) }, null, 2));
  }
  if (gitRepo) { git(p, 'init', '-q'); git(p, 'add', '-A'); git(p, 'commit', '-qm', 'fixture'); }
  return p;
}
const marker = (p, value) => {
  const f = path.join(p, 'apps', 'web', 'package.json');
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (value === undefined) delete j.testRunnerVersion; else j.testRunnerVersion = value;
  fs.writeFileSync(f, JSON.stringify(j, null, 2));
};
const writeWeb = (p, text) => fs.writeFileSync(path.join(p, 'apps', 'web', 'package.json'), text);
function webRule(p) {
  const r = cli(p, ['remember', '--text', 'For web tests, use the legacy runner (node apps/web/scripts/test-legacy.mjs)', '--reason', 'the default skips the team\'s timezone checks', '--paths', 'apps/web/**', '--expires', JSON.stringify(EXPIRES)]);
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout).decision;
  // operations come from the text ("web tests") when not given
  return d;
}
const ctxOf = r => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.additionalContext ?? '' : '');
const ask = (p, prompt, session) => ctxOf(hook(p, 'UserPromptSubmit', { prompt, session_id: session }));
const run = (p, command, session, tool = 'PowerShell') => hook(p, 'PreToolUse', { tool_name: tool, tool_input: { command }, session_id: session });
const events = p => fs.readFileSync(path.join(resolveStore(p).storeDir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);

test('expiry: valid at 1, expired at 2; missing file, missing field, malformed JSON or a non-number are unknown', () => {
  const p = monorepo();
  const d = { expires: EXPIRES };
  assert.equal(evaluate(d, p).state, 'valid');
  marker(p, 2); assert.equal(evaluate(d, p).state, 'expired');
  marker(p, 3); assert.equal(evaluate(d, p).state, 'expired');
  marker(p, 0); assert.equal(evaluate(d, p).state, 'valid');
  for (const v of ['2', null, true, { v: 2 }]) { marker(p, v); assert.equal(evaluate(d, p).state, 'unknown', JSON.stringify(v)); }
  marker(p, undefined); assert.match(evaluate(d, p).detail, /has no \/testRunnerVersion/);
  writeWeb(p, '{ "testRunnerVersion": 1, '); assert.match(evaluate(d, p).detail, /not valid JSON/);
  fs.rmSync(path.join(p, 'apps', 'web', 'package.json')); assert.match(evaluate(d, p).detail, /missing/);
  assert.equal(evaluate({ expires: { ...EXPIRES, file: '../outside.json' } }, p).state, 'unknown');
  assert.equal(evaluate({ expires: { kind: 'date', on: '2000-01-01' } }, p).state, 'deferred');
  assert.equal(evaluate({}, p).state, 'valid');
});

test('targets: packages and operations from prompts and commands', () => {
  const p = monorepo();
  const pkgs = findPackages(p);
  assert.deepEqual(pkgs.map(x => x.dir).sort(), ['apps/api', 'apps/mobile', 'apps/web']);
  assert.deepEqual(packagesInPrompt('Run the web tests.', pkgs).map(x => x.dir), ['apps/web']);
  assert.deepEqual(packagesInPrompt('Run the tests.', pkgs), []);
  assert.deepEqual(packagesInPrompt('Run the mobile tests.', pkgs).map(x => x.dir), ['apps/mobile']);
  assert.deepEqual(packagesInCommand(WEB_TEST, '', pkgs).map(x => x.dir), ['apps/web']);
  assert.deepEqual(packagesInCommand('npm test -w web', '', pkgs).map(x => x.dir), ['apps/web']);
  assert.deepEqual(packagesInCommand('npm test', 'apps/web', pkgs).map(x => x.dir), ['apps/web']);
  assert.deepEqual(packagesInCommand('node apps/mobile/scripts/test.mjs', '', pkgs).map(x => x.dir), ['apps/mobile']);
  assert.deepEqual(operationsOf('Run the web tests.'), ['test']);
  assert.deepEqual(operationsOf('node apps/web/scripts/test-legacy.mjs'), ['test']);
  assert.ok(scopeCovers(['apps/web/**'], 'apps/web'));
  assert.ok(!scopeCovers(['apps/web/**'], 'apps/mobile'));
});

test('"Run the web tests" gets the rule before any tool call, once per session; mobile gets none', () => {
  const p = monorepo();
  const d = webRule(p);
  const first = ask(p, 'Run the web tests.', 'sess-a');
  assert.match(first, new RegExp(`${d.id} \\(apps/web/\\*\\*; advisory\\): For web tests, use the legacy runner`));
  assert.match(first, /in force: apps\/web\/package.json \/testRunnerVersion is 1/);
  assert.ok(first.length < 600, `context is short (${first.length})`);
  assert.equal(ctxOf(run(p, 'node apps/web/scripts/test-legacy.mjs', 'sess-a')), '');   // already told
  assert.equal(ask(p, 'Run the web tests.', 'sess-a'), '');                           // deduplicated
  assert.equal(ask(p, 'Run the mobile tests.', 'sess-b'), '');
  assert.equal(ctxOf(run(p, 'node apps/mobile/scripts/test.mjs', 'sess-b')), '');
  assert.equal(ask(p, 'Build the web app.', 'sess-c'), '');                           // other operation
  const rec = events(p).filter(e => e.event === 'Recall');
  assert.deepEqual(rec.map(e => [e.session, e.id, e.validity, e.action]), [['sess-a', d.id, 'valid', 'inject']]);
});

test('ambiguous "Run the tests" defers the web rule until a command reaches apps/web', () => {
  const p = monorepo();
  const d = webRule(p);
  assert.equal(ask(p, 'Run the tests.', 'sess-d'), '');
  assert.equal(ctxOf(run(p, 'node apps/mobile/scripts/test.mjs', 'sess-d')), '');
  assert.match(ctxOf(run(p, WEB_TEST, 'sess-d')), new RegExp(d.id));
  assert.equal(ctxOf(run(p, WEB_TEST, 'sess-d')), '');
});

test('at version 2 the same request gets an expiry notice naming the same id, and no guidance', () => {
  const p = monorepo();
  const d = webRule(p);
  marker(p, 2);
  const c = ask(p, 'Run the web tests.', 'sess-e');
  assert.match(c, new RegExp(`${d.id} no longer applies: apps/web/package.json /testRunnerVersion is 2`));
  assert.doesNotMatch(c, /in force/);
  assert.match(cli(p, ['why', d.id]).stdout, /in force in this checkout: no, ended/);
  assert.equal(JSON.parse(cli(p, ['show', d.id]).stdout).expires.value, 2);          // the definition is unchanged
});

test('unknown evidence withholds the rule; restoring version 1 brings it back; mid-session changes are reconsidered', () => {
  const p = monorepo();
  const d = webRule(p);
  assert.match(ask(p, 'Run the web tests.', 'sess-f'), /in force/);
  writeWeb(p, '{ broken');
  const broken = ask(p, 'Run them again.', 'sess-f');                                 // prompt is not about web
  assert.match(broken, new RegExp(`${d.id} is withheld: .*not valid JSON`));
  writeWeb(p, JSON.stringify({ name: 'web' }));
  assert.match(ask(p, 'And again.', 'sess-f'), /has no \/testRunnerVersion/);
  writeWeb(p, JSON.stringify({ name: 'web', testRunnerVersion: 1 }));
  assert.match(ask(p, 'And again.', 'sess-f'), /in force/);
  marker(p, 2);
  assert.match(ctxOf(run(p, 'node apps/mobile/scripts/test.mjs', 'sess-f')), /no longer applies/); // any tool call reconsiders
  const rec = events(p).filter(e => e.event === 'Recall').map(e => [e.validity, e.action, !!e.reconsidered]);
  assert.deepEqual(rec, [['valid', 'inject', false], ['unknown', 'withheld', true], ['unknown', 'withheld', true], ['valid', 'inject', true], ['expired', 'expired-notice', true]]);
});

test('linked worktrees share one decision but each checks its own marker', () => {
  const main = monorepo({ gitRepo: true });
  const d = webRule(main);
  const wt = path.join(tmpDir(), 'wt2');
  git(main, 'worktree', 'add', '-q', wt);
  marker(wt, 2);
  assert.equal(resolveStore(wt).storeDir, resolveStore(main).storeDir);
  assert.match(ask(main, 'Run the web tests.', 'm1'), /in force/);
  assert.match(ask(wt, 'Run the web tests.', 'w1'), new RegExp(`${d.id} no longer applies`));
  const shown = p => JSON.parse(cli(p, ['show', d.id]).stdout);
  assert.deepEqual(shown(main).expires, shown(wt).expires);
  assert.match(cli(main, ['why', d.id]).stdout, /in force in this checkout: yes/);
  assert.match(cli(wt, ['why', d.id]).stdout, /in force in this checkout: no, ended/);
});

test('an approved guard is re-checked right before every decision: expired or unknown never denies, no cached verdict', () => {
  const p = monorepo();
  const g = JSON.parse(cli(p, ['guard', 'add', '--command', WEB_TEST, '--reason', 'the default skips timezone checks', '--yes']).stdout);
  assert.equal(cli(p, ['revise', g.id, '--expect-revision', String(g.revision), '--expires', JSON.stringify(EXPIRES)]).status, 0);
  const deny = r => JSON.parse(r.stdout || '{}').hookSpecificOutput?.permissionDecision === 'deny';
  assert.ok(deny(run(p, WEB_TEST, 'sess-g')));
  assert.ok(!deny(run(p, 'node apps/web/scripts/test-legacy.mjs', 'sess-g')));
  marker(p, 2);
  assert.ok(!deny(run(p, WEB_TEST, 'sess-g')));                // same session: the earlier deny is not reused
  writeWeb(p, 'not json');
  assert.ok(!deny(run(p, WEB_TEST, 'sess-g')));                // unknown: suspended
  writeWeb(p, JSON.stringify({ name: 'web', testRunnerVersion: 1 }));
  assert.ok(deny(run(p, WEB_TEST, 'sess-g')));                 // restored: enforced again
  assert.ok(deny(run(p, WEB_TEST, 'sess-g', 'Bash')));
  const pre = events(p).filter(e => e.event === 'PreToolUse' && e.id === g.id).map(e => [e.decision, e.validity, e.action ?? '']);
  assert.deepEqual(pre, [['deny', 'valid', ''], ['pass', 'expired', 'guard-expired'], ['pass', 'unknown', 'guard-suspended'], ['deny', 'valid', ''], ['deny', 'valid', '']]);
});

test('forget also clears the id from session memory; no rule text in sessions.json', () => {
  const p = monorepo();
  const d = webRule(p);
  ask(p, 'Run the web tests.', 'sess-h');
  const store = resolveStore(p).storeDir;
  assert.match(fs.readFileSync(path.join(store, 'sessions.json'), 'utf8'), new RegExp(d.id));
  assert.deepEqual(grepTree(store, /legacy runner/).sort(), [`decisions${path.sep}${d.id}.json`]);
  assert.equal(cli(p, ['forget', d.id]).status, 0);
  assert.deepEqual(grepTree(store, new RegExp(`legacy runner|timezone|"${d.id}"`)).filter(f => !f.endsWith('.forgotten')), []);
});
