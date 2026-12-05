// Step 03: durable, project-scoped decision storage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveStore } from '../scripts/lib/identity.mjs';
import { redact } from '../scripts/lib/redact.mjs';
import { tmpDir, cli, cliAsync, git, storeOf, grepTree } from './helpers.mjs';

const remember = (p, extra = []) => cli(p, ['remember', '--text', 'Use pnpm, not npm', '--reason', 'the lockfile is pnpm-lock.yaml', '--by', 'user', ...extra]);
const json = r => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };

test('identity: ordinary repo, subfolder, same-named clones, linked worktree, non-git folder', () => {
  const root = tmpDir();
  const a = path.join(root, 'one', 'proj'); const b = path.join(root, 'two', 'proj');
  for (const d of [a, b]) { fs.mkdirSync(d, { recursive: true }); git(d, 'init', '-q'); }
  fs.mkdirSync(path.join(a, 'src', 'deep'), { recursive: true });

  const ia = resolveStore(a);
  assert.equal(ia.kind, 'git');
  assert.equal(ia.storeDir, path.join(a, '.git', 'never-say-it-twice'));
  assert.equal(resolveStore(path.join(a, 'src', 'deep')).storeDir, ia.storeDir, 'a subfolder uses its repo store');
  assert.notEqual(resolveStore(b).storeDir, ia.storeDir, 'same folder name, independent clone: separate store');

  fs.writeFileSync(path.join(a, 'f.txt'), 'x'); git(a, 'add', '.'); git(a, 'commit', '-qm', 'init');
  const wt = path.join(root, 'proj-wt');
  git(a, 'worktree', 'add', '-q', wt);
  const iw = resolveStore(wt);
  assert.equal(iw.kind, 'worktree');
  assert.equal(iw.storeDir, ia.storeDir, 'a linked worktree shares its main repo store');

  const plain = path.join(root, 'plain'); fs.mkdirSync(plain);
  assert.deepEqual([resolveStore(plain).kind, resolveStore(plain).storeDir], ['dir', storeOf(plain)]);
});

test('same-named independent repo retrieves nothing; worktree retrieves the same record', () => {
  const root = tmpDir();
  const a = path.join(root, 'one', 'proj'); const b = path.join(root, 'two', 'proj');
  for (const d of [a, b]) { fs.mkdirSync(d, { recursive: true }); git(d, 'init', '-q'); }
  fs.writeFileSync(path.join(a, 'f.txt'), 'x'); git(a, 'add', '.'); git(a, 'commit', '-qm', 'init');
  const { decision } = json(remember(a));
  assert.equal(cli(b, ['show', decision.id]).status, 5);
  assert.deepEqual(json(cli(b, ['list'])), []);
  const wt = path.join(root, 'wt'); git(a, 'worktree', 'add', '-q', wt);
  assert.equal(json(cli(wt, ['show', decision.id])).reason, decision.reason);
  // The store sits inside .git, so the working tree stays clean.
  assert.equal(git(a, 'status', '--porcelain'), '');
});

test('record has stable id, revision, scope, reason, source, timestamps, consent and optional typed expiry', () => {
  const p = tmpDir();
  const expires = { kind: 'json-number', file: 'package.json', pointer: '/engines/major', op: '>=', value: 3 };
  const { decision: d } = json(remember(p, ['--paths', 'src/legacy/**', '--expires', JSON.stringify(expires)]));
  assert.match(d.id, /^d_[a-z2-7]{10}$/);
  assert.equal(d.revision, 1);
  assert.deepEqual(d.scope, { paths: ['src/legacy/**'] });
  assert.deepEqual(d.source, { by: 'user', via: 'cli' });
  assert.deepEqual(d.enforcement, { consent: false, mode: 'advisory' });
  assert.deepEqual(d.expires, expires);
  assert.ok(Date.parse(d.createdAt) && d.createdAt === d.updatedAt);

  const r2 = json(cli(p, ['revise', d.id, '--expect-revision', '1', '--reason', 'pnpm workspaces need it']));
  assert.equal(r2.id, d.id);
  assert.equal(r2.revision, 2);
  assert.equal(r2.history.length, 1);
  assert.equal(r2.history[0].reason, d.reason);
  assert.deepEqual(json(cli(p, ['show', d.id])), r2);

  assert.equal(cli(p, ['remember', '--text', 't', '--reason', 'r', '--expires', '{"kind":"json-number","file":"../x.json","pointer":"/a","op":">=","value":1}']).status, 2);
  assert.equal(cli(p, ['remember', '--text', 't', '--reason', 'r', '--expires', '{"kind":"someday"}']).status, 2);
  assert.equal(cli(p, ['remember', '--text', 't', '--reason', 'r', '--expires', '{"kind":"date","on":"2027-01-31"}']).status, 0);
  assert.equal(cli(p, ['remember', '--text', 'no reason given']).status, 2);
});

test('duplicate writes return the existing decision instead of a copy (also when concurrent)', async () => {
  const p = tmpDir();
  const first = json(remember(p));
  const again = json(cli(p, ['remember', '--text', '  use PNPM,  not npm ', '--reason', 'other words']));
  assert.equal(again.duplicate, true);
  assert.equal(again.decision.id, first.decision.id);
  const q = tmpDir();
  const runs = await Promise.all(Array.from({ length: 6 }, () => cliAsync(q, ['remember', '--text', 'One rule', '--reason', 'r'])));
  for (const r of runs) assert.equal(r.status, 0, r.stderr);
  assert.equal(new Set(runs.map(r => JSON.parse(r.stdout).decision.id)).size, 1);
  assert.equal(json(cli(q, ['list'])).length, 1);
});

test('concurrent updates to one revision: exactly one wins, the rest get a conflict', async () => {
  const p = tmpDir();
  const { decision } = json(remember(p));
  const runs = await Promise.all(Array.from({ length: 6 }, (_, i) =>
    cliAsync(p, ['revise', decision.id, '--expect-revision', '1', '--reason', `writer ${i}`])));
  const codes = runs.map(r => r.status).sort();
  assert.deepEqual(codes, [0, 4, 4, 4, 4, 4], runs.map(r => r.stderr).join('\n'));
  const final = json(cli(p, ['show', decision.id]));
  assert.equal(final.revision, 2);
  assert.equal(final.reason, JSON.parse(runs.find(r => r.status === 0).stdout).reason);
});

test('interrupted write leaves the previous revision intact and the store usable', () => {
  const p = tmpDir();
  const { decision } = json(remember(p));
  const crash = cli(p, ['revise', decision.id, '--expect-revision', '1', '--reason', 'never lands'], { env: { NSIT_TEST_CRASH: 'before-rename' } });
  assert.equal(crash.status, 9);
  const dir = path.join(storeOf(p), 'decisions');
  assert.ok(fs.readdirSync(dir).some(n => n.endsWith('.tmp')), 'the crashed write left only a temp file');
  assert.deepEqual(json(cli(p, ['show', decision.id])), decision);
  // The crashed process's lock is taken over at once (its owner is dead), so the next write proceeds.
  const t0 = Date.now();
  assert.equal(json(cli(p, ['revise', decision.id, '--expect-revision', '1', '--reason', 'lands'])).revision, 2);
  assert.ok(Date.now() - t0 < 2500, 'no wait for a stale lock');
  // A torn (half-written) decision file is skipped, not fatal.
  fs.writeFileSync(path.join(dir, 'd_bbbbbbbbbb.json'), '{"id":"d_bbb');
  assert.equal(json(cli(p, ['list'])).length, 1);
});

test('forget removes the payload from the record, its history and temp files: no copy anywhere in the store', () => {
  const p = tmpDir();
  const { decision } = json(cli(p, ['remember', '--text', 'Rule CANARY_TEXT_91', '--reason', 'Because CANARY_REASON_91']));
  json(cli(p, ['revise', decision.id, '--expect-revision', '1', '--text', 'Rule CANARY_REV2_91']));
  cli(p, ['revise', decision.id, '--expect-revision', '2', '--reason', 'CANARY_TMP_91'], { env: { NSIT_TEST_CRASH: 'before-rename' } });
  assert.ok(grepTree(storeOf(p), /CANARY_/).length > 0);
  const f = json(cli(p, ['forget', decision.id]));
  assert.equal(f.forgotten, true);
  assert.deepEqual(grepTree(storeOf(p), /CANARY_/), []);
  assert.equal(cli(p, ['show', decision.id]).status, 5);
  assert.deepEqual(json(cli(p, ['list', '--all'])), []);
  assert.equal(cli(p, ['revise', decision.id, '--expect-revision', '2', '--reason', 'x']).status, 5, 'a forgotten id cannot be revived');
});

test('secrets are redacted before anything is stored', () => {
  const p = tmpDir();
  const key = ['sk', 'ant', 'api03', 'Z'.repeat(30)].join('-');
  const gh = 'ghp_' + 'A'.repeat(36);
  // Fake values are assembled at runtime so the repo's secret scanner never sees a literal credential shape.
  const dbUrl = 'postgres:' + '//' + ['bob', 'hunter2'].join(':') + '@db/x';
  const { decision } = json(cli(p, ['remember', '--text', `Deploy with API_KEY=${key} only`, '--reason', `token ${gh} and ${dbUrl}`]));
  assert.doesNotMatch(JSON.stringify(decision), /sk-ant|ghp_A|hunter2/);
  assert.deepEqual(grepTree(storeOf(p), /sk-ant|ghp_A|hunter2/), []);
  assert.equal(redact('PASSWORD="abc def"'), 'PASSWORD=[redacted]');
});

test('project.json identifies the store without paths or payload', () => {
  const p = tmpDir();
  json(remember(p));
  const where = json(cli(p, ['where']));
  assert.equal(where.kind, 'dir');
  assert.match(where.projectId, /^[0-9a-f-]{36}$/);
  const pj = JSON.parse(fs.readFileSync(path.join(storeOf(p), 'project.json'), 'utf8'));
  assert.deepEqual(Object.keys(pj).sort(), ['createdAt', 'kind', 'projectId', 'schema']);
});
