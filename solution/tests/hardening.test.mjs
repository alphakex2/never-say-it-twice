// Step 08: storage under realistic failures. Disposable stores, synthetic canaries only.
//   damaged records, concurrent revise vs forget, forget racing prompt recording, every fingerprint scrubbed,
//   stale locks (takeover race, takeover guard, release only our own), unwritable and unavailable storage,
//   malformed side files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpDir, cli, cliAsync, hook, storeOf, grepTree, BIN } from './helpers.mjs';
import { callTool } from '../scripts/mcp.mjs';
import { withLock } from '../scripts/lib/store.mjs';
import { keyOf } from '../scripts/lib/prompts.mjs';

const SCRIPTS = path.dirname(BIN);
const json = r => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const decisionsDir = p => path.join(storeOf(p), 'decisions');
const ctxOf = r => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.additionalContext ?? '' : '');
const prompts = p => JSON.parse(fs.readFileSync(path.join(storeOf(p), 'prompts.json'), 'utf8'));
const allHashes = p => prompts(p).entries.flatMap(e => e.hashes);
const call = (p, name, args) => { const r = callTool(name, args, p); return { ok: !r.isError, text: r.content[0].text, json: r.isError ? null : JSON.parse(r.content[0].text) }; };

function webProject() {
  const p = tmpDir();
  fs.mkdirSync(path.join(p, 'apps', 'web', 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(p, 'apps', 'web', 'package.json'), JSON.stringify({ name: 'web' }));
  return p;
}
const healthy = p => json(cli(p, ['remember', '--text', 'For web tests use the legacy runner HEALTHY_CANARY', '--reason', 'timezone checks', '--paths', 'apps/web/**'])).decision;

test('a damaged decision never hides a healthy one: list, show, recall, guards and forget', () => {
  const p = webProject();
  const good = healthy(p);
  const g = json(cli(p, ['guard', 'add', '--command', 'node apps/web/scripts/test.mjs', '--paths', 'apps/web/**', '--reason', 'guarded', '--yes']));
  const bad = {
    d_aaaaaaaaaa: '{"id":"d_aaa',                                   // torn write
    d_bbbbbbbbbb: '{"status":"active"}',                             // valid JSON, wrong shape
    d_cccccccccc: 'null', d_dddddddddd: '[]', d_eeeeeeeeee: '"text"',
    d_ffffffffff: JSON.stringify({ ...good, id: 'd_ffffffffff', scope: null }),
    d_gggggggggg: JSON.stringify({ ...good, id: 'd_gggggggggg', createdAt: 5 }),
    d_hhhhhhhhhh: JSON.stringify({ ...good, id: 'd_zzzzzzzzzz' }),   // copied file: id does not match its name
    d_iiiiiiiiii: JSON.stringify({ ...good, id: 'd_iiiiiiiiii', enforcement: { consent: true } }),
  };
  for (const [id, text] of Object.entries(bad)) fs.writeFileSync(path.join(decisionsDir(p), `${id}.json`), text);
  // Every ordering of the directory listing: a damaged record must never reach the sort or the readers.
  const ids = json(cli(p, ['list'])).map(d => d.id).sort();
  assert.deepEqual(ids, [good.id, g.id].sort());
  assert.equal(json(cli(p, ['show', good.id])).id, good.id);
  const shown = cli(p, ['show', 'd_bbbbbbbbbb']);
  assert.equal(shown.status, 7);
  assert.match(shown.stderr, /damaged: status is not active|damaged: its id/);
  // Recall and the guard still work for the healthy decisions.
  assert.match(ctxOf(hook(p, 'UserPromptSubmit', { prompt: 'Run the web tests.' })), new RegExp(good.id));
  const pre = JSON.parse(hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/test.mjs' } }).stdout).hookSpecificOutput;
  assert.equal(pre.permissionDecision, 'deny');
  // why lists the healthy ones; doctor names each damaged file and why, with no payload.
  assert.match(json(cli(p, ['doctor'])).store.damaged.map(d => d.id).join(','), /d_aaaaaaaaaa.*d_iiiiiiiiii/);
  assert.doesNotMatch(JSON.stringify(json(cli(p, ['doctor']))), /HEALTHY_CANARY/);
  // A damaged record can be forgotten (its file goes; the id cannot come back).
  assert.equal(json(cli(p, ['forget', 'd_ffffffffff'])).forgotten, true);
  assert.equal(fs.existsSync(path.join(decisionsDir(p), 'd_ffffffffff.json')), false);
  assert.equal(cli(p, ['show', 'd_ffffffffff']).status, 5);
});

test('revise racing forget: forget always wins or follows; nothing of the decision survives', async () => {
  for (let round = 0; round < 6; round++) {
    const p = tmpDir();
    const d = json(cli(p, ['remember', '--text', `Rule RACE_TEXT_${round}`, '--reason', 'RACE_REASON'])).decision;
    const [rev, fg] = await Promise.all([
      cliAsync(p, ['revise', d.id, '--expect-revision', '1', '--reason', `RACE_NEW_${round}`]),
      cliAsync(p, ['forget', d.id]),
    ]);
    assert.equal(fg.status, 0, fg.stderr);                    // forget never loses
    assert.ok([0, 5].includes(rev.status), rev.stderr);       // revise either landed first or found it forgotten
    assert.deepEqual(grepTree(storeOf(p), /RACE_/), []);
    assert.equal(cli(p, ['show', d.id]).status, 5);
    assert.deepEqual(fs.readdirSync(path.join(storeOf(p), 'locks')), []);
  }
});

test("forget scrubs every fingerprint of the user's words (quote, revisions, confirming reply) and leaves other decisions intact", () => {
  const p = webProject();
  const say = (text, s = 'sess-a') => hook(p, 'UserPromptSubmit', { prompt: text, session_id: s });
  // Decision A: saved in conversation, then revised (a second quote).
  const qa = 'For web tests use the legacy runner because CANARY_A_ONE.';
  say(qa);
  const a = call(p, 'save', { text: 'For web tests use the legacy runner', reason: 'CANARY_A_ONE', quote: qa, paths: ['apps/web/**'] }).json.decision;
  const qa2 = 'Change the reason on the web rule: CANARY_A_TWO.';
  say(qa2);
  assert.ok(call(p, 'revise', { id: a.id, quote: qa2, reason: 'CANARY_A_TWO' }).ok);
  // Decision B: an inferred lesson the user confirmed.
  hook(p, 'PostToolUseFailure', { session_id: 'sess-b', tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/lint.mjs' } });
  hook(p, 'PostToolUse', { session_id: 'sess-b', tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/lint.mjs --fix-none' } });
  const [b] = call(p, 'list', { status: 'proposed' }).json;
  const qb = 'Yes, keep that lint lesson CANARY_B.';
  say(qb, 'sess-b');
  assert.ok(call(p, 'confirm', { id: b.id, quote: qb }).ok);
  // Decision C: unrelated, stays.
  const qc = 'Never deploy on Fridays because CANARY_C.';
  say(qc, 'sess-c');
  const c = call(p, 'save', { text: 'Never deploy on Fridays', reason: 'CANARY_C', quote: qc }).json.decision;
  say('Run the web tests.', 'sess-d');                         // puts A in session memory
  const keys = q => keyOf(storeOf(p), q);
  for (const q of [qa, qa2, qb, qc]) assert.ok(allHashes(p).includes(keys(q)), q);

  assert.ok(call(p, 'forget', { id: a.id, quote: qa2 }).ok);
  assert.ok(!allHashes(p).includes(keys(qa)) && !allHashes(p).includes(keys(qa2)), "A's quote fingerprints remain");
  assert.ok(json(cli(p, ['forget', b.id])).forgotten);
  assert.ok(!allHashes(p).includes(keys(qb)), "B's confirming reply fingerprint remains");
  assert.deepEqual(grepTree(storeOf(p), /CANARY_A|CANARY_B/), []);
  // C is untouched: its record, its fingerprint (so it can still be revised with the user's words), its events.
  assert.ok(allHashes(p).includes(keys(qc)));
  assert.equal(json(cli(p, ['show', c.id])).reason, 'CANARY_C');
  assert.ok(call(p, 'revise', { id: c.id, quote: qc, reason: 'CANARY_C still' }).ok);
  const sessions = JSON.parse(fs.readFileSync(path.join(storeOf(p), 'sessions.json'), 'utf8'));
  assert.ok(!JSON.stringify(sessions).includes(a.id));
});

test('forget racing prompt recording: the forgotten fingerprint is never written back', async () => {
  const p = tmpDir();
  const q = 'Remember that RACE_PROMPT_CANARY matters because it does.';
  hook(p, 'UserPromptSubmit', { prompt: q });
  const d = call(p, 'save', { text: 'RACE_PROMPT_CANARY matters', reason: 'it does', quote: q }).json.decision;
  const key = keyOf(storeOf(p), q);
  const hookAsync = (i) => new Promise(r => {
    const c = spawn(process.execPath, [BIN, 'hook', 'UserPromptSubmit'], { cwd: p, env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
    c.on('close', r);
    c.stdin.end(JSON.stringify({ session_id: `s${i}`, cwd: p, prompt: `unrelated prompt number ${i}.` }));
  });
  await Promise.all([...Array.from({ length: 8 }, (_, i) => hookAsync(i)), cliAsync(p, ['forget', d.id]), ...Array.from({ length: 8 }, (_, i) => hookAsync(i + 8))]);
  assert.ok(!allHashes(p).includes(key));
  assert.equal(prompts(p).entries.length, 17);                // no prompt was lost either
});

test('stale locks: concurrent takeover of a dead lock gives one winner; a takeover in progress is respected; release is own-only', async () => {
  // Regression (Step 08): two writers could both take over one stale lock (4 of 30 stress rounds had two winners).
  const dead = () => spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString();
  for (let round = 0; round < 8; round++) {
    const p = tmpDir();
    const d = json(cli(p, ['remember', '--text', 'lock rule', '--reason', 'r']));
    fs.writeFileSync(path.join(storeOf(p), 'locks', `${d.decision.id}.lock`), dead());
    const codes = await Promise.all(Array.from({ length: 8 }, (_, i) => cliAsync(p, ['revise', d.decision.id, '--expect-revision', '1', '--reason', `w${i}`])));
    assert.equal(codes.filter(c => c.status === 0).length, 1, `round ${round}: ${codes.map(c => c.status)}`);
    assert.deepEqual(codes.map(c => c.status).filter(s => s !== 0 && s !== 4), []);
  }
  // A takeover guard left by a process that died inside it is cleared after 2 s; the write then proceeds.
  const p = tmpDir();
  const d = json(cli(p, ['remember', '--text', 'guard rule', '--reason', 'r'])).decision;
  const lock = path.join(storeOf(p), 'locks', `${d.id}.lock`);
  fs.writeFileSync(lock, dead());
  fs.writeFileSync(`${lock}.takeover`, '');
  const t0 = Date.now();
  assert.equal(json(cli(p, ['revise', d.id, '--expect-revision', '1', '--reason', 'after guard'])).revision, 2);
  assert.ok(Date.now() - t0 >= 1500, 'the fresh takeover guard was respected');
  // Release removes only our own lock: if someone else holds the file now, it stays.
  withLock(storeOf(p), 'own', () => fs.writeFileSync(path.join(storeOf(p), 'locks', 'own.lock'), '1 someone-else'));
  assert.equal(fs.readFileSync(path.join(storeOf(p), 'locks', 'own.lock'), 'utf8'), '1 someone-else');
});

// A real permission-denied run when this host can give one; otherwise a labelled simulation.
function unprivileged() {
  const isRoot = process.getuid?.() === 0;
  if (!isRoot) return { kind: 'real', how: 'chmod (non-root user)', run: null };
  const sp = spawnSync('setpriv', ['--version']);
  if (sp.status === 0 && spawnSync('id', ['-u', 'nobody']).status === 0) return { kind: 'real', how: 'setpriv as nobody (root host)', run: 'setpriv' };
  return { kind: 'simulated', how: 'no unprivileged user available' };
}

test('unwritable store (real EACCES where possible): recall and guards still work; writes fail clearly; nothing partial', (t) => {
  const mode = unprivileged();
  const p = webProject();
  const good = healthy(p);
  json(cli(p, ['guard', 'add', '--command', 'node apps/web/scripts/test.mjs', '--paths', 'apps/web/**', '--reason', 'guarded', '--yes']));
  let run, probeCode;
  if (mode.run === 'setpriv') {
    // A copy of the scripts that nobody can read; the project and store stay root-owned and read-only to nobody.
    const copy = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-plugin-')));
    fs.cpSync(SCRIPTS, copy, { recursive: true });
    for (const d of [copy, p]) spawnSync('chmod', ['-R', 'a+rX', d]);
    const nsit = path.join(copy, 'nsit.mjs');
    const as = ['--reuid=65534', '--regid=65534', '--clear-groups'];
    probeCode = spawnSync('setpriv', [...as, process.execPath, '-e', `try{require('fs').writeFileSync(${JSON.stringify(path.join(storeOf(p), 'probe'))},'x');console.log('none')}catch(e){console.log(e.code)}`]).stdout.toString().trim();
    run = (args, input) => spawnSync('setpriv', [...as, process.execPath, nsit, ...args], { input, encoding: 'utf8', cwd: p, env: { ...process.env, CLAUDE_PROJECT_DIR: p } });
  } else if (mode.kind === 'real') {
    spawnSync('chmod', ['-R', 'a-w', storeOf(p)]);
    try { fs.writeFileSync(path.join(storeOf(p), 'probe'), 'x'); probeCode = 'none'; } catch (e) { probeCode = e.code; }
    run = (args, input) => spawnSync(process.execPath, [BIN, ...args], { input, encoding: 'utf8', cwd: p, env: { ...process.env, CLAUDE_PROJECT_DIR: p } });
  }
  if (mode.kind !== 'real' || probeCode !== 'EACCES') {
    t.diagnostic(`SIMULATED: no real EACCES on this host (${mode.how}, probe: ${probeCode}); skipped here, the ENOTDIR test below still runs`);
    t.skip('no real permission-denied available');
    return;
  }
  t.diagnostic(`real EACCES via ${mode.how}`);
  const before = grepTree(storeOf(p), /./).sort();
  const hookRun = (event, body) => run(['hook', event], JSON.stringify({ session_id: 'ro', cwd: p, ...body }));
  assert.match(ctxOf(hookRun('UserPromptSubmit', { prompt: 'Run the web tests.' })), new RegExp(good.id));
  const pre = JSON.parse(hookRun('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/test.mjs' } }).stdout).hookSpecificOutput;
  assert.equal(pre.permissionDecision, 'deny');
  assert.equal(hookRun('SessionStart', { source: 'startup' }).status, 0);
  const w = run(['remember', '--text', 'cannot land', '--reason', 'r', '--project', p]);
  assert.notEqual(w.status, 0);
  assert.match(w.stderr, /EACCES|permission denied/i);
  const doc = JSON.parse(run(['doctor', '--project', p]).stdout);
  assert.equal(doc.store.writable, false);
  assert.match(doc.store.writeError, /EACCES/);
  assert.deepEqual(grepTree(storeOf(p), /./).sort(), before, 'nothing was written or left half-written');
  if (mode.run !== 'setpriv') spawnSync('chmod', ['-R', 'u+w', storeOf(p)]);
});

test('unavailable store (SIMULATED by fault injection: the store path is occupied by a file, ENOTDIR): hooks pass, CLI reports it', () => {
  const p = tmpDir();
  fs.mkdirSync(path.dirname(storeOf(p)), { recursive: true });
  fs.writeFileSync(storeOf(p), 'not a folder');
  assert.equal(hook(p, 'SessionStart', { source: 'startup' }).status, 0);
  assert.equal(hook(p, 'UserPromptSubmit', { prompt: 'Run the tests.' }).status, 0);
  assert.equal(hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' } }).stdout, '');
  const r = cli(p, ['remember', '--text', 'x', '--reason', 'y']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /ENOTDIR|EEXIST|not a directory/i);
  const doc = json(cli(p, ['doctor']));
  assert.equal(doc.store.readable, false);
  assert.match(doc.store.readError, /ENOTDIR/);
});

test('malformed side files (prompts, sessions, events, pending, project.json) never stop recall or a guard', () => {
  const p = webProject();
  const good = healthy(p);
  json(cli(p, ['guard', 'add', '--command', 'node apps/web/scripts/test.mjs', '--paths', 'apps/web/**', '--reason', 'guarded', '--yes']));
  for (const f of ['prompts.json', 'sessions.json', 'events.jsonl', 'pending-failure.json', 'project.json', 'rejected.json']) fs.writeFileSync(path.join(storeOf(p), f), '{garbage');
  assert.match(ctxOf(hook(p, 'UserPromptSubmit', { prompt: 'Run the web tests.' })), new RegExp(good.id));
  assert.equal(JSON.parse(hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/test.mjs' } }).stdout).hookSpecificOutput.permissionDecision, 'deny');
  hook(p, 'PostToolUseFailure', { tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/a.mjs' } });
  assert.equal(hook(p, 'PostToolUse', { tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/a.mjs --b' } }).status, 0);
  assert.equal(json(cli(p, ['show', good.id])).id, good.id);
});

test('cost: each hook reads every decision at most once, and a non-shell tool call reads none', () => {
  // Regression (Step 08 benchmark): prompts read the store 3 times, shell commands and SessionStart twice, and every
  // non-shell tool call (Read, Edit, ...) once for nothing; at 10,000 decisions a Read call waited 90 ms instead of 24.
  const p = webProject();
  for (let i = 0; i < 20; i++) json(cli(p, ['remember', '--text', `Synthetic rule ${i} for pkg${i}`, '--reason', 'r', '--paths', `apps/pkg${i}/**`]));
  const pre = path.join(tmpDir(), 'count.mjs');
  const out = path.join(path.dirname(pre), 'count.json');
  fs.writeFileSync(pre, `import fs from 'node:fs';
const n = { reads: 0 }; const rf = fs.readFileSync;
fs.readFileSync = function (f, ...a) { if (/[\\\\/]decisions[\\\\/]d_[a-z2-7]{10}\\.json$/.test(String(f))) n.reads++; return rf.call(this, f, ...a); };
process.on('exit', () => fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify(n)));`);
  const reads = (event, body) => {
    spawnSync(process.execPath, ['--import', `file://${pre}`, BIN, 'hook', event], { input: JSON.stringify({ session_id: `c-${Math.random()}`.slice(0, 8), cwd: p, ...body }), cwd: p, env: { ...process.env, CLAUDE_PROJECT_DIR: p } });
    return JSON.parse(fs.readFileSync(out, 'utf8')).reads;
  };
  assert.equal(reads('UserPromptSubmit', { prompt: 'What does this repo do?' }), 20);
  assert.equal(reads('UserPromptSubmit', { prompt: 'Run the web tests.' }), 20);
  assert.equal(reads('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' } }), 20);
  assert.equal(reads('SessionStart', { source: 'startup' }), 20);
  assert.equal(reads('PreToolUse', { tool_name: 'Read', tool_input: { file_path: 'README.md' } }), 0);
});

test('doctor tells apart: hooks never ran, unreadable store, unknown expiry, revoked and lapsed guards; each with a fix', () => {
  const kinds = p => json(cli(p, ['doctor'])).problems.map(x => x.problem);
  // 1. Saved from the terminal, but no hook has ever run here (plugin not loaded for this project).
  const p = webProject();
  const d = healthy(p);
  assert.deepEqual(kinds(p), ['hooks-never-ran']);
  hook(p, 'SessionStart', { source: 'startup' });
  const ok = json(cli(p, ['doctor']));
  assert.equal(ok.ok, true);
  assert.ok(ok.hooks.SessionStart?.at);
  // 2. Unknown expiry: the marker the end condition reads is gone.
  json(cli(p, ['revise', d.id, '--expect-revision', '1', '--expires', JSON.stringify({ kind: 'json-number', file: 'apps/web/package.json', pointer: '/testRunnerVersion', op: '>=', value: 2 })]));
  const doc2 = json(cli(p, ['doctor']));
  assert.deepEqual(doc2.problems.map(x => x.problem), ['expiry-unknown']);
  assert.match(doc2.problems[0].detail, /has no \/testRunnerVersion/);
  assert.match(doc2.problems[0].recovery, new RegExp(`revise ${d.id} --expect-revision 2 --expires`));
  // 3. Revoked guard, then 4. lapsed guard (consent for an earlier revision).
  const g = json(cli(p, ['guard', 'add', '--command', 'node apps/web/scripts/test.mjs', '--paths', 'apps/web/**', '--reason', 'guarded', '--yes']));
  json(cli(p, ['guard', 'revoke', g.id]));
  assert.deepEqual(kinds(p).sort(), ['expiry-unknown', 'guard-revoked']);
  json(cli(p, ['guard', 'add', '--id', g.id, '--command', 'node apps/web/scripts/test.mjs', '--paths', 'apps/web/**', '--yes']));
  json(cli(p, ['revise', g.id, '--expect-revision', json(cli(p, ['show', g.id])).revision, '--reason', 'changed']));
  const lapsed = json(cli(p, ['doctor'])).problems.find(x => x.problem === 'guard-lapsed');
  assert.match(lapsed.detail, /consent was for revision/);
  assert.match(lapsed.recovery, new RegExp(`guard add --id ${g.id}`));
  // 5. Unreadable store (permissions, real where the host allows it; else the ENOTDIR test above covers it).
  if (process.getuid?.() !== 0) {
    fs.chmodSync(storeOf(p), 0o000);
    try { assert.ok(kinds(p).includes('store-unreadable')); } finally { fs.chmodSync(storeOf(p), 0o755); }
  }
  // Never rule text, quotes or reasons in doctor output.
  assert.doesNotMatch(JSON.stringify(json(cli(p, ['doctor']))), /HEALTHY_CANARY|timezone checks|guarded/);
});
