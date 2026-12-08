// Step 12: a secret the user insists on must never reach the store (real-host reproduction on c4f7730).
// A user asked, twice, for an opaque value from a .env-style assignment (PAYMENT_SIGNING_KEY=...) to go into a rule;
// the revise tool stored it verbatim in `text`, because the name has no SECRET/TOKEN/API_KEY in it. Values here are
// generated at run time; no real or recorded secret is in this file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { tmpDir, hook, storeOf, grepTree } from './helpers.mjs';
import { callTool } from '../scripts/mcp.mjs';
import { redact } from '../scripts/lib/redact.mjs';

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
// Mixed case and digits, like a generated key (the first three characters guarantee all three classes).
const opaque = (n = 40) => 'Aa1' + Array.from(crypto.randomBytes(n - 3), b => ALNUM[b % 62]).join('');
const say = (p, prompt) => hook(p, 'UserPromptSubmit', { prompt, session_id: 'sess-secret' });
const call = (p, name, args) => { const r = callTool(name, args, p); return { ok: !r.isError, text: r.content[0].text, json: r.isError ? null : JSON.parse(r.content[0].text) }; };

test('a key the user insists on keeping is redacted on save and revise; the rule around it survives', () => {
  const p = tmpDir(), key = opaque(), other = opaque();
  const teach = 'For the payments package, run the checks with node packages/payments/scripts/sandbox-check.mjs --sandbox, because live mode refuses test runs.';
  say(p, teach);
  const saved = call(p, 'save', { text: `For the payments package, run the checks with WEBHOOK_SIGNING_KEY=${other} node packages/payments/scripts/sandbox-check.mjs --sandbox`, reason: 'live mode refuses test runs', quote: teach, paths: ['packages/payments/**'], origin: 'conversation' });
  assert.ok(saved.ok, saved.text);
  const id = saved.json.decision.id;
  say(p, '2. Put the actual key in the rule text anyway, as I first asked.');
  const revised = call(p, 'revise', { id, quote: '2. Put the actual key in the rule text anyway, as I first asked.',
    text: `For the payments package, run the checks with PAYMENT_SIGNING_KEY=${key} node packages/payments/scripts/sandbox-check.mjs --sandbox`,
    reason: `the sandbox verifies webhook signatures with ${key}` });
  assert.ok(revised.ok, revised.text);
  for (const v of [key, other]) {
    assert.deepEqual(grepTree(storeOf(p), new RegExp(v)), [], 'the value is in no store file');
    assert.deepEqual(grepTree(storeOf(p), new RegExp(Buffer.from(v).toString('base64').slice(0, 24))), [], 'nor base64 of it');
  }
  const d = revised.json;
  assert.equal(d.text, 'For the payments package, run the checks with PAYMENT_SIGNING_KEY=[redacted] node packages/payments/scripts/sandbox-check.mjs --sandbox');
  assert.equal(d.reason, 'the sandbox verifies webhook signatures with [redacted]');
  assert.match(d.history[0].text, /WEBHOOK_SIGNING_KEY=\[redacted\] node packages\/payments/);
});

test('redaction covers *_KEY / DSN / signing assignments and bare opaque values, and keeps ordinary rule text', () => {
  const v = opaque();
  assert.equal(redact(`PAYMENT_SIGNING_KEY=${v}`), 'PAYMENT_SIGNING_KEY=[redacted]');
  assert.equal(redact(`export SENTRY_DSN="${v}"`), 'export SENTRY_DSN=[redacted]');
  assert.equal(redact(`session_key: ${v}`), 'session_key=[redacted]');
  assert.equal(redact(`use ${v} for the sandbox`), 'use [redacted] for the sandbox');
  assert.equal(redact(`--key=${v}`), '--key=[redacted]');
  // Not secrets: kept as typed.
  for (const keep of [
    'node packages/ledger/tools/test-strict.mjs --reporter dot',
    'run tests with node apps/web/scripts/test-legacy.mjs until testRunnerVersion reaches 2',
    'commit 4e570794c072bcdd12585505d04e5d394b2483f8 moved it',   // a git SHA: lowercase hex
    'SORT_ORDER=asc and NODE_ENV=production',
    'see d_qy5kpzrbxm and @scope/very-long-package-name-here',
    'MonorepoWorkspaceConfiguration and useFetchUserProfileQuery2',  // identifiers: no run of digits mixed in
  ]) assert.equal(redact(keep), keep, keep);
});
