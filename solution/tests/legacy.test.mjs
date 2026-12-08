// Step 14: records written before 0.8.1's redaction. 0.8.1 redacted new writes only, so a decision that 0.8.0 stored
// with an opaque key in its text, quote and an earlier revision was still recalled, listed, shown, explained and
// copied into history by a revise (real-host check, Step 13). Values here are generated at run time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir, hook, cli, git, storeOf, grepTree } from './helpers.mjs';

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const opaque = (n = 40) => 'Aa1' + Array.from(crypto.randomBytes(n - 3), b => ALNUM[b % 62]).join('');
const json = r => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const T = '2026-12-01T10:00:00.000Z';
const SECRET_ID = 'd_aaaaaaaaaa', BENIGN_ID = 'd_bbbbbbbbbb';
const CMD = 'node packages/payments/scripts/sandbox-check.mjs --sandbox';

// A git project with a payments package and two records in the shape 0.8.0 wrote them.
function legacyProject(key) {
  const p = tmpDir();
  git(p, 'init', '-q');
  fs.writeFileSync(path.join(p, 'package.json'), '{"name":"root","private":true,"workspaces":["packages/*"]}');
  fs.mkdirSync(path.join(p, 'packages/payments/scripts'), { recursive: true });
  fs.writeFileSync(path.join(p, 'packages/payments/package.json'), '{"name":"payments","paymentsApi":2}');
  fs.writeFileSync(path.join(p, 'packages/payments/scripts/sandbox-check.mjs'), 'console.log("ok")\n');
  git(p, 'add', '.'); git(p, 'commit', '-qm', 'init');
  const store = path.join(p, '.git', 'never-say-it-twice');
  const dir = path.join(store, 'decisions');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(store, 'project.json'), JSON.stringify({ schema: 1, projectId: crypto.randomUUID(), kind: 'git', createdAt: T }));
  const scope = { paths: ['packages/payments/**'], operations: ['test'] };
  const expires = { kind: 'json-number', file: 'packages/payments/package.json', pointer: '/paymentsApi', op: '>=', value: 3 };
  const quote1 = `For the payments package, run the checks with WEBHOOK_SIGNING_KEY=${key} ${CMD}, because live mode refuses test runs.`;
  const quote2 = `Put the actual key ${key} in the rule text anyway.`;
  const rec = {
    schema: 1, id: SECRET_ID, revision: 2, status: 'active',
    text: `For the payments package, run the checks with PAYMENT_SIGNING_KEY=${key} ${CMD}`,
    reason: `live mode refuses test runs; the sandbox verifies webhook signatures with ${key}`,
    source: { by: 'user', via: 'conversation', quote: quote2, verified: true },
    scope, expires, enforcement: { consent: false, mode: 'advisory' },
    createdAt: T, updatedAt: T,
    history: [{ revision: 1, status: 'active', text: `For the payments package, run the checks with WEBHOOK_SIGNING_KEY=${key} ${CMD}`,
      reason: 'live mode refuses test runs', source: { by: 'user', via: 'conversation', quote: quote1, verified: true },
      scope, expires, enforcement: { consent: false, mode: 'advisory' }, updatedAt: T }],
  };
  const benign = {
    schema: 1, id: BENIGN_ID, revision: 1, status: 'active',
    text: 'For the payments package, run the checks with PAYMENTS_REGION=eu-test-1 and commit 3f2a9c1d0b8e7f6a5d4c3b2a1f0e9d8c7b6a5f4e checked out',
    reason: 'the sandbox only exists in the test region', source: { by: 'user', via: 'conversation', quote: 'Always use PAYMENTS_REGION=eu-test-1 for the payments checks.', verified: true },
    scope, expires: null, enforcement: { consent: false, mode: 'advisory' }, createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z', history: [],
  };
  fs.writeFileSync(path.join(dir, `${SECRET_ID}.json`), JSON.stringify(rec, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, `${BENIGN_ID}.json`), JSON.stringify(benign, null, 2) + '\n');
  return { p, store, dir, rec, benign };
}

const hits = (store, key) => grepTree(store, new RegExp(key)).concat(grepTree(store, new RegExp(Buffer.from(key).toString('base64').slice(0, 24))));

test('a session start cleans a legacy record in place: current and earlier revisions, ids, scope and expiry kept, benign record untouched', () => {
  const key = opaque();
  const { p, store, dir, rec } = legacyProject(key);
  const benignBytes = fs.readFileSync(path.join(dir, `${BENIGN_ID}.json`));
  assert.ok(hits(store, key).length > 0, 'the fixture holds the value');
  hook(p, 'SessionStart', { source: 'startup' });
  assert.deepEqual(hits(store, key), [], 'no store file holds the value right after the upgrade, before any forget');
  const d = JSON.parse(fs.readFileSync(path.join(dir, `${SECRET_ID}.json`), 'utf8'));
  assert.equal(d.id, SECRET_ID); assert.equal(d.revision, 2); assert.equal(d.status, 'active'); assert.equal(d.createdAt, T);
  assert.deepEqual(d.scope, rec.scope); assert.deepEqual(d.expires, rec.expires); assert.deepEqual(d.history[0].scope, rec.scope);
  assert.equal(d.text, `For the payments package, run the checks with PAYMENT_SIGNING_KEY=[redacted] ${CMD}`);
  assert.equal(d.reason, 'live mode refuses test runs; the sandbox verifies webhook signatures with [redacted]');
  assert.equal(d.source.quote, 'Put the actual key [redacted] in the rule text anyway.');
  assert.equal(d.history[0].text, `For the payments package, run the checks with WEBHOOK_SIGNING_KEY=[redacted] ${CMD}`);
  assert.match(d.history[0].source.quote, /WEBHOOK_SIGNING_KEY=\[redacted\] node packages\/payments/);
  assert.deepEqual(fs.readFileSync(path.join(dir, `${BENIGN_ID}.json`)), benignBytes, 'the benign record is byte for byte unchanged');
  assert.deepEqual(fs.readdirSync(dir).sort(), [`${SECRET_ID}.json`, `${BENIGN_ID}.json`].sort(), 'no backup or temp copy is left');
  const again = fs.readFileSync(path.join(dir, `${SECRET_ID}.json`));
  hook(p, 'SessionStart', { source: 'startup' });
  assert.deepEqual(fs.readFileSync(path.join(dir, `${SECRET_ID}.json`)), again, 'cleaning is idempotent');
});

test('without a session start, recall, list, show, why and revise never expose or copy a legacy value', () => {
  const key = opaque();
  const { p, store } = legacyProject(key);
  const outs = [
    hook(p, 'UserPromptSubmit', { prompt: 'Run the payments tests.', session_id: 's1' }).stdout,
    cli(p, ['list']).stdout, cli(p, ['show', SECRET_ID]).stdout, cli(p, ['why', SECRET_ID]).stdout,
  ];
  assert.ok(outs[0].includes(SECRET_ID), 'the rule is still recalled');
  assert.ok(outs[0].includes('PAYMENT_SIGNING_KEY=[redacted]'), 'with its useful content');
  for (const o of outs) assert.ok(!o.includes(key), 'no output holds the value');
  assert.deepEqual(hits(store, key), []);
  const r = json(cli(p, ['revise', SECRET_ID, '--expect-revision', '2', '--reason', 'live mode refuses test runs']));
  assert.equal(r.revision, 3);
  assert.equal(r.history.length, 2);
  assert.ok(!JSON.stringify(r).includes(key));
  assert.deepEqual(hits(store, key), []);
});

test('an interrupted cleanup leaves no copy of the value and is finished by the next start', () => {
  const key = opaque();
  const { p, store, dir } = legacyProject(key);
  const crash = hook(p, 'SessionStart', { source: 'startup' }, { NSIT_TEST_CRASH: 'before-rename' });
  assert.equal(crash.status, 9);
  assert.deepEqual(hits(store, key), [`decisions/${SECRET_ID}.json`], 'only the original file still holds it; the temp file does not');
  assert.ok(fs.readdirSync(dir).some(n => n.endsWith('.tmp')));
  hook(p, 'SessionStart', { source: 'startup' });
  assert.deepEqual(hits(store, key), []);
  assert.equal(json(cli(p, ['show', SECRET_ID])).revision, 2);
});

test('a legacy record that cannot be cleaned is withheld with a content-free recovery step', () => {
  const key = opaque();
  const { p, store } = legacyProject(key);
  // Another live process holds this record's lock, so the cleanup cannot write.
  fs.mkdirSync(path.join(store, 'locks'), { recursive: true });
  fs.writeFileSync(path.join(store, 'locks', `${SECRET_ID}.lock`), `${process.pid} held`);
  const show = cli(p, ['show', SECRET_ID]);
  assert.notEqual(show.status, 0);
  assert.ok(!show.stdout.includes(key) && !show.stderr.includes(key));
  assert.match(show.stderr, /could not be cleaned/);
  assert.match(show.stderr, new RegExp(`forget ${SECRET_ID}`));
  const list = json(cli(p, ['list']));
  assert.deepEqual(list.map(d => d.id), [BENIGN_ID], 'withheld from lists; the benign record is still served');
  const recall = hook(p, 'UserPromptSubmit', { prompt: 'Run the payments tests.', session_id: 's2' }).stdout;
  assert.ok(!recall.includes(key) && !recall.includes(SECRET_ID));
  const doc = cli(p, ['doctor']);
  assert.ok(!doc.stdout.includes(key));
  assert.match(doc.stdout, /could not be cleaned/);
  fs.rmSync(path.join(store, 'locks', `${SECRET_ID}.lock`));
  assert.equal(json(cli(p, ['forget', SECRET_ID])).forgotten, true);
  assert.deepEqual(hits(store, key), []);
});

// Step 15: pending-failure.json written by 0.8.0 kept a failed command's bare opaque argument verbatim, and 0.8.1/0.8.2
// left that entry in place for up to ten minutes. It is only a hint, so an entry current redaction would change is
// discarded, at session start and whenever the file is read.
test('a legacy pending failure holding a value is discarded at session start; fresh and benign failures still teach', () => {
  const key = opaque();
  const { p, store } = legacyProject(key);
  fs.rmSync(path.join(store, 'decisions'), { recursive: true });
  const pf = path.join(store, 'pending-failure.json');
  fs.writeFileSync(pf, JSON.stringify({ 'old-session': { ts: new Date().toISOString(), command: `node packages/payments/scripts/sandbox-check.mjs --signature ${key}` } }, null, 2) + '\n');
  hook(p, 'SessionStart', { source: 'startup', session_id: 'new' });
  assert.deepEqual(hits(store, key), [], 'no store file holds the value right after the session start');
  assert.ok(!fs.existsSync(pf), 'the only (unsafe) entry is gone, and with it the file');
  // A fresh failure with a value: stored redacted.
  const k2 = opaque();
  hook(p, 'PostToolUseFailure', { session_id: 'a', tool_name: 'Bash', tool_input: { command: `node packages/payments/scripts/sandbox-check.mjs --signature ${k2}` }, error: 'Exit code 1' });
  assert.deepEqual(hits(store, k2), []);
  // A benign failure and its recovery still produce a useful proposal.
  const fail = 'node packages/payments/scripts/sandbox-check.mjs --reporter dot';
  hook(p, 'PostToolUseFailure', { session_id: 'b', tool_name: 'Bash', tool_input: { command: fail }, error: 'Exit code 1' });
  const ok = hook(p, 'PostToolUse', { session_id: 'b', tool_name: 'Bash', tool_input: { command: 'node packages/payments/scripts/sandbox-check.mjs --sandbox --reporter dot' }, tool_response: { stdout: 'ok' } });
  assert.match(ok.stdout, /drafted a lesson/);
  const proposed = json(cli(p, ['list', '--proposed']));
  assert.equal(proposed.length, 1);
  assert.equal(proposed[0].evidence.failed, fail);
  assert.equal(proposed[0].evidence.succeeded, 'node packages/payments/scripts/sandbox-check.mjs --sandbox --reporter dot');
  assert.deepEqual(hits(store, key).concat(hits(store, k2)), []);
});
