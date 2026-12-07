// Step 04: learning from ordinary corrections and from confirmed recovery; why, review and forget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpDir, hook, cli, storeOf, grepTree } from './helpers.mjs';
import { callTool } from '../scripts/mcp.mjs';
import { units, normalize } from '../scripts/lib/prompts.mjs';
import { sameTask, lessonScope } from '../scripts/lib/lessons.mjs';
import { looksLikeRule } from '../scripts/nsit.mjs';

const MCP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'mcp.mjs');
const CORRECTION = 'For web tests, use the legacy runner because the default skips timezone checks.';

function project() {
  const p = tmpDir();
  fs.mkdirSync(path.join(p, 'apps', 'web', 'scripts'), { recursive: true });
  return p;
}
const say = (p, prompt, session = 'sess-one') => hook(p, 'UserPromptSubmit', { prompt, session_id: session });
const call = (p, name, args) => {
  const r = callTool(name, args, p);
  return { ok: !r.isError, text: r.content[0].text, json: r.isError ? null : (() => { try { return JSON.parse(r.content[0].text); } catch { return null; } })() };
};
const failThenPass = (p, failed, passed, session = 'sess-one') => {
  hook(p, 'PostToolUseFailure', { session_id: session, tool_name: 'Bash', tool_input: { command: failed }, error: 'exit 1' });
  return hook(p, 'PostToolUse', { session_id: session, tool_name: 'Bash', tool_input: { command: passed }, tool_response: {} });
};

test('a correction is saved once, scoped, with the user\'s words as attribution, and advisory', () => {
  const p = project();
  say(p, CORRECTION);
  const r = call(p, 'save', {
    text: 'For web tests, use the legacy runner', reason: 'the default skips timezone checks',
    quote: CORRECTION, paths: ['apps/web/**'], origin: 'conversation',
  });
  assert.ok(r.ok, r.text);
  const d = r.json.decision;
  assert.equal(r.json.duplicate, false);
  assert.deepEqual(d.scope, { paths: ['apps/web/**'] });
  assert.equal(d.reason, 'the default skips timezone checks');
  assert.equal(d.source.by, 'user');
  assert.equal(d.source.via, 'conversation');
  assert.equal(d.source.quote, CORRECTION);
  assert.equal(d.source.verified, true);
  assert.deepEqual(d.enforcement, { consent: false, mode: 'advisory' });

  // Said again (same words, or Claude words the rule a little differently): still one decision.
  say(p, CORRECTION);
  const again = call(p, 'save', { text: 'Web tests: use the legacy runner', reason: 'default skips timezone checks', quote: CORRECTION, paths: ['apps/web/**'] });
  assert.equal(again.json.duplicate, true);
  assert.equal(again.json.decision.id, d.id);
  const reworded = call(p, 'save', { text: 'for the web tests use legacy runner', reason: 'x', quote: CORRECTION, paths: ['apps/web/**'] });
  assert.equal(reworded.json.decision.id, d.id);
  assert.equal(call(p, 'list', {}).json.length, 1);

  // The opposite rule is not merged into it.
  say(p, "For web tests, don't use the legacy runner because it is slow.");
  const opposite = call(p, 'save', { text: "For web tests, don't use the legacy runner", reason: 'it is slow', quote: "For web tests, don't use the legacy runner because it is slow.", paths: ['apps/web/**'] });
  assert.equal(opposite.json.duplicate, false);
});

test('attribution: a quote the user never sent, or a paraphrase, is refused and nothing is written', () => {
  const p = project();
  say(p, CORRECTION);
  for (const quote of ['Always use the legacy runner for everything.', 'use legacy runner for web tests', '', undefined]) {
    const r = call(p, 'save', { text: 'Use the legacy runner', reason: 'r', quote, paths: ['apps/web/**'] });
    assert.equal(r.ok, false);
    assert.match(r.text, /unverified/);
  }
  assert.equal(call(p, 'list', { status: 'all' }).json.length, 0);
  // Sentence-level quotes, curly apostrophes and missing end punctuation still match.
  assert.ok(units('Run it now. For web tests, use the legacy runner.').includes(normalize('For web tests, use the legacy runner')));
  assert.equal(normalize('the team’s  “timezone”  checks.'), normalize('the team\'s "timezone" checks'));
});

test('free text reaches the writer intact as data through the MCP server (apostrophes, double quotes, $, backticks, spaces)', async () => {
  const p = project();
  const reason = 'the runner skips the team\'s timezone checks, and "UTC+14"  cases; $HOME `date` && echo hi';
  const prompt = `Remember: use the legacy runner because ${reason}`;
  say(p, `/never-say-it-twice:remember ${prompt}`);
  const child = spawn(process.execPath, [MCP], { cwd: p, env: { ...process.env, CLAUDE_PROJECT_DIR: p } });
  const replies = [];
  let buf = '';
  child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { replies.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const send = m => child.stdin.write(JSON.stringify(m) + '\n');
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'save', arguments: { text: 'use the legacy runner', reason, quote: prompt, origin: 'explicit' } } });
  await new Promise(r => { const t = setInterval(() => { if (replies.length >= 3) { clearInterval(t); r(); } }, 10); });
  child.kill();
  assert.equal(replies[0].result.serverInfo.name, 'never-say-it-twice');
  assert.deepEqual(replies[1].result.tools.map(t => t.name), ['save', 'list', 'show', 'why', 'rescope', 'revise', 'confirm', 'reject', 'forget']);
  const saved = JSON.parse(replies[2].result.content[0].text).decision;
  assert.equal(saved.reason, reason);                       // byte for byte, double space included
  assert.equal(saved.source.via, 'skill:remember');
  const onDisk = JSON.parse(cli(p, ['show', saved.id]).stdout);
  assert.equal(onDisk.reason, reason);
});

test('looksLikeRule nudges on corrections; the hook adds context but never saves by itself', () => {
  assert.ok(looksLikeRule(CORRECTION));
  assert.ok(!looksLikeRule('Run the web tests.'));
  const p = project();
  const r = say(p, CORRECTION);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /never-say-it-twice:learn/);
  assert.equal(call(p, 'list', { status: 'all' }).json.length, 0);
  // No prompt text is kept anywhere in the store, only salted hashes.
  assert.deepEqual(grepTree(storeOf(p), /legacy runner|timezone/), []);
});

test('same task: same program and a shared meaningful word; plain retries and inspection commands do not count', () => {
  assert.ok(sameTask('node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs --runner legacy'));
  assert.ok(sameTask('npm test', 'cd apps/web && npm run test:legacy'));
  assert.ok(!sameTask('node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs'));
  assert.ok(!sameTask('ls apps/web/x', 'ls apps/web'));
  assert.ok(!sameTask('node apps/web/scripts/test.mjs', 'python apps/web/scripts/test.py'));
  const p = project();
  assert.deepEqual(lessonScope(p, p, 'node apps/web/scripts/test.mjs --runner legacy'), ['apps/web/**']);
  assert.deepEqual(lessonScope(p, path.join(p, 'apps', 'web'), 'npm test'), ['apps/web/**']);
  assert.deepEqual(lessonScope(p, p, 'npm test'), ['**']);
});

test('failure then recovery proposes one inferred, scoped lesson that is not active and blocks nothing', () => {
  const p = project();
  const r = failThenPass(p, 'node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs --runner legacy');
  const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx, /inferred and NOT active/);
  const [d] = call(p, 'list', { status: 'proposed' }).json;
  assert.equal(d.status, 'proposed');
  assert.equal(d.source.by, 'claude');
  assert.equal(d.source.inferred, true);
  assert.deepEqual(d.scope, { paths: ['apps/web/**'] });
  assert.deepEqual(Object.keys(d.evidence).sort(), ['count', 'failed', 'firstSeen', 'lastSeen', 'succeeded']);
  assert.equal(call(p, 'list', {}).json.length, 0);           // not active
  // The user stating a similar rule themselves is saved as their own decision, not merged into the proposal.
  const own = 'In apps/web, run node apps/web/scripts/test.mjs --runner legacy instead of node apps/web/scripts/test.mjs.';
  say(p, own);
  const mine = call(p, 'save', { text: own.slice(0, -1), reason: 'r', quote: own, paths: ['apps/web/**'] }).json;
  assert.equal(mine.duplicate, false);
  assert.equal(mine.decision.source.by, 'user');
  call(p, 'forget', { id: mine.decision.id, quote: own });

  // Repeated failures: still one proposal, counted; never a guard, never a deny.
  for (let i = 0; i < 5; i++) failThenPass(p, 'node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs --runner legacy', `s${i}`);
  for (let i = 0; i < 5; i++) hook(p, 'PostToolUseFailure', { session_id: 'loop', tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/test.mjs' } });
  const all = call(p, 'list', { status: 'all' }).json;
  assert.equal(all.length, 1);
  assert.equal(all[0].evidence.count, 6);
  assert.equal(all[0].enforcement.consent, false);
  const pre = hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/test.mjs' } });
  assert.equal(pre.stdout, '');
  // PowerShell (Claude Code's shell tool on Windows) is watched the same way.
  const q = project();
  hook(q, 'PostToolUseFailure', { session_id: 'ps', tool_name: 'PowerShell', tool_input: { command: 'node apps/web/scripts/test.mjs' } });
  hook(q, 'PostToolUse', { session_id: 'ps', tool_name: 'PowerShell', tool_input: { command: 'node apps/web/scripts/test.mjs --runner legacy' } });
  assert.equal(call(q, 'list', { status: 'proposed' }).json.length, 1);
});

test('accept: confirmation needs the user\'s words sent after the proposal; it becomes active and advisory', () => {
  const p = project();
  say(p, 'Yes, keep that lesson.');                           // sent before the proposal existed
  failThenPass(p, 'node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs --runner legacy');
  const [d] = call(p, 'list', { status: 'proposed' }).json;
  const early = call(p, 'confirm', { id: d.id, quote: 'Yes, keep that lesson.' });
  assert.equal(early.ok, false);
  assert.match(early.text, /since this was proposed/);
  assert.equal(call(p, 'confirm', { id: d.id, quote: 'Sure' }).ok, false); // never said
  say(p, 'Yes, keep that lesson.');
  const c = call(p, 'confirm', { id: d.id, quote: 'Yes, keep that lesson.' });
  assert.ok(c.ok, c.text);
  assert.equal(c.json.id, d.id);
  assert.equal(c.json.status, 'active');
  assert.deepEqual(c.json.enforcement, { consent: false, mode: 'advisory' });
  assert.equal(c.json.source.inferred, true);
  assert.equal(c.json.source.confirmedBy, 'user');
  assert.match(call(p, 'why', { id: d.id }).text, /inferred by Claude from a failed run and a successful retry; confirmed by the user on \d{4}-\d{2}-\d{2} \("Yes, keep that lesson."\)/);
  // Seen again after confirmation: nothing new is proposed.
  failThenPass(p, 'node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs --runner legacy');
  assert.equal(call(p, 'list', { status: 'proposed' }).json.length, 0);
});

test('reject: the proposal is deleted and the same lesson is not proposed again', () => {
  const p = project();
  failThenPass(p, 'node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs --runner legacy');
  const [d] = call(p, 'list', { status: 'proposed' }).json;
  say(p, 'No, do not keep that.');
  const r = call(p, 'reject', { id: d.id, quote: 'No, do not keep that.' });
  assert.ok(r.ok, r.text);
  assert.equal(call(p, 'list', { status: 'all' }).json.length, 0);
  assert.match(call(p, 'show', { id: d.id }).text, /forgotten/);
  failThenPass(p, 'node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs --runner legacy');
  assert.equal(call(p, 'list', { status: 'all' }).json.length, 0);
  assert.deepEqual(grepTree(storeOf(p), /runner legacy/), []);
});

test('why shows attribution; rescope keeps the id; forget removes the decision, its history and its event lines', () => {
  const p = project();
  say(p, CORRECTION);
  const { decision: d } = call(p, 'save', { text: 'For web tests, use the legacy runner', reason: 'the default skips timezone checks', quote: CORRECTION, paths: ['apps/**'] }).json;
  assert.match(call(p, 'why', {}).text, /in their words: "For web tests, use the legacy runner because the default skips timezone checks\." \(matches a message they sent\)/);
  assert.equal(call(p, 'rescope', { id: d.id, paths: ['apps/web/**'], quote: 'Only apps/web.' }).ok, false);
  say(p, 'That should only apply to apps/web.');
  const r = call(p, 'rescope', { id: d.id, paths: ['apps/web/**'], quote: 'That should only apply to apps/web.' }).json;
  assert.equal(r.id, d.id);
  assert.equal(r.revision, 2);
  assert.deepEqual(r.scope.paths, ['apps/web/**']);
  assert.deepEqual(r.history[0].scope.paths, ['apps/**']);
  hook(p, 'PostToolUse', { tool_name: 'Bash', tool_input: { command: 'x' } });
  fs.appendFileSync(path.join(storeOf(p), 'events.jsonl'), JSON.stringify({ event: 'PreToolUse', id: d.id }) + '\n');

  assert.equal(call(p, 'forget', { id: d.id, quote: 'forget it' }).ok, false);
  say(p, `/never-say-it-twice:forget ${d.id}`);
  assert.ok(fs.readFileSync(path.join(storeOf(p), 'prompts.json'), 'utf8').includes(d.source.quoteKey));
  assert.ok(call(p, 'forget', { id: d.id, quote: d.id }).ok);
  assert.ok(!fs.readFileSync(path.join(storeOf(p), 'prompts.json'), 'utf8').includes(d.source.quoteKey));
  assert.match(call(p, 'show', { id: d.id }).text, /forgotten/);
  // Only the tombstone (id and time, no payload) still names it.
  assert.deepEqual(grepTree(storeOf(p), new RegExp(`legacy runner|timezone|apps/\\*\\*|"${d.id}"`)).filter(f => !f.endsWith('.forgotten')), []);
});

test("revise in conversation keeps the id, needs the user's words, keeps history, lets guard consent lapse, and forget scrubs every revision's hash", () => {
  const p = project();
  say(p, CORRECTION);
  const { decision: d } = call(p, 'save', { text: 'For web tests, use the legacy runner', reason: 'the default skips timezone checks', quote: CORRECTION, paths: ['apps/web/**'], operations: ['test'] }).json;
  JSON.parse(cli(p, ['guard', 'add', '--id', d.id, '--command', 'node apps/web/scripts/test.mjs', '--paths', 'apps/web/**', '--yes']).stdout);
  const change = 'Change the reason: the default skips timezone and locale checks.';
  assert.equal(call(p, 'revise', { id: d.id, reason: 'x', quote: change }).ok, false, 'not said yet');
  say(p, change);
  assert.equal(call(p, 'revise', { id: d.id, quote: change }).ok, false, 'nothing to change');
  const r = call(p, 'revise', { id: d.id, reason: 'the default skips timezone and locale checks', quote: change }).json;
  assert.equal(r.id, d.id);
  assert.equal(r.revision, 3);
  assert.equal(r.reason, 'the default skips timezone and locale checks');
  assert.equal(r.source.quote, change);
  assert.equal(r.history[0].reason, 'the default skips timezone checks');
  assert.equal(r.enforcement.consent, false, 'consent was for the previous revision');
  assert.equal(call(p, 'list', {}).json.length, 1, 'one decision, not two');
  const prompts = () => fs.readFileSync(path.join(storeOf(p), 'prompts.json'), 'utf8');
  assert.ok(prompts().includes(d.source.quoteKey) && prompts().includes(r.source.quoteKey));
  say(p, `/never-say-it-twice:forget ${d.id}`);
  assert.ok(call(p, 'forget', { id: d.id, quote: `/never-say-it-twice:forget ${d.id}` }).ok);
  assert.ok(!prompts().includes(d.source.quoteKey) && !prompts().includes(r.source.quoteKey));
});

test('a confirmed lesson is recalled in a fresh session as inferred AND confirmed, advisory, never as a pending guess', () => {
  // Regression (Step 08 reproduction): recall said only "Why: Inferred from this session: ..." for a lesson the user
  // had confirmed, and a fresh session called it "only a guess ... not something you've approved".
  const p = project();
  fs.writeFileSync(path.join(p, 'apps', 'web', 'package.json'), JSON.stringify({ name: 'web' }));
  failThenPass(p, 'node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs --runner legacy');
  const [d] = call(p, 'list', { status: 'proposed' }).json;
  assert.doesNotMatch(d.reason, /this session/);
  say(p, 'Yes, keep that lesson for apps/web.');
  assert.ok(call(p, 'confirm', { id: d.id, quote: 'Yes, keep that lesson for apps/web.' }).ok);
  const recalled = (session, prompt = 'Run the web tests.') => JSON.parse(say(p, prompt, session).stdout || '{}').hookSpecificOutput?.additionalContext ?? '';
  const t = recalled('fresh-one');
  const lineOf = t.split('\n').find(l => l.startsWith(`- ${d.id} `));
  assert.ok(lineOf, t);
  assert.match(lineOf, /\(apps\/web\/\*\*; advisory\)/);
  assert.match(lineOf, /Origin: inferred by Claude from a failed run and a successful retry; confirmed by the user on \d{4}-\d{2}-\d{2}; it is an agreed rule, not a pending proposal\./);
  assert.match(lineOf, /Why: `node apps\/web\/scripts\/test.mjs` failed, then `node apps\/web\/scripts\/test.mjs --runner legacy` succeeded/);
  assert.doesNotMatch(t, /this session|NOT confirmed|NOT active|awaiting/);
  // why/review say the same origin and status.
  assert.match(call(p, 'why', { id: d.id }).text, /\[active, rev 2\][\s\S]*mode: advisory[\s\S]*from: inferred by Claude from a failed run and a successful retry; confirmed by the user on/);

  // A lesson stored by an older version keeps its old reason text on disk; recall no longer repeats "this session".
  const file = path.join(storeOf(p), 'decisions', `${d.id}.json`);
  const old = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...old, reason: `Inferred from this session: ${old.reason}` }));
  const t2 = recalled('fresh-two');
  assert.match(t2, /confirmed by the user/);
  assert.doesNotMatch(t2, /this session/);

  // An inferred lesson made active without the user's confirmation (only possible from the terminal) says so.
  const q = project();
  fs.writeFileSync(path.join(q, 'apps', 'web', 'package.json'), JSON.stringify({ name: 'web' }));
  failThenPass(q, 'node apps/web/scripts/test.mjs', 'node apps/web/scripts/test.mjs --runner legacy');
  const [e] = call(q, 'list', { status: 'proposed' }).json;
  assert.equal(cli(q, ['revise', e.id, '--expect-revision', '1', '--status', 'active']).status, 0);
  const t3 = JSON.parse(say(q, 'Run the web tests.', 'fresh-three').stdout).hookSpecificOutput.additionalContext;
  assert.match(t3, /Origin: inferred by Claude from a failed run and a successful retry; NOT confirmed by the user\./);
  assert.doesNotMatch(t3, /agreed rule/);
});
