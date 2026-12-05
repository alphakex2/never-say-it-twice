// Step 02 behaviour, kept: hook events, guard consent, PreToolUse denial, sanitized diagnostics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { guardVerdict } from '../scripts/lib/guard.mjs';
import { tmpDir, cli, hook, storeOf, grepTree } from './helpers.mjs';

const guardDecision = { id: 'd_aaaaaaaaaa', status: 'active', revision: 1, scope: { paths: ['**'] },
  enforcement: { consent: true, command: 'node scripts/make-receipt.mjs', scope: ['**'], boundRevision: 1, grantedBy: 'user', grantedAt: '2026-01-01' } };

test('guard matches only the guarded command, for Bash and PowerShell, with chains, ./ prefixes and backslashes', () => {
  const p = tmpDir();
  const run = (c, tool = 'Bash') => guardVerdict([guardDecision], { tool, command: c, projectDir: p })?.decision.id ?? null;
  assert.equal(run('node scripts/make-receipt.mjs'), 'd_aaaaaaaaaa');
  assert.equal(run('cd . && node ./scripts/make-receipt.mjs --a'), 'd_aaaaaaaaaa');
  assert.equal(run(String.raw`node .\scripts\make-receipt.mjs`, 'PowerShell'), 'd_aaaaaaaaaa');
  assert.equal(run('node scripts/make-receipt.mjs.bak'), null);
  assert.equal(run('node scripts/other.mjs'), null);
});

test('guard add refuses without explicit --yes and writes nothing', () => {
  const p = tmpDir();
  const r = cli(p, ['guard', 'add', '--command', 'node x.mjs', '--reason', 'r']);
  assert.equal(r.status, 3);
  assert.equal(fs.existsSync(storeOf(p)), false);
});

test('PreToolUse denies a guarded command, passes others, and guard clear lifts it', () => {
  const p = tmpDir();
  const add = cli(p, ['guard', 'add', '--command', 'node scripts/make-receipt.mjs', '--reason', 'fixture', '--yes']);
  assert.equal(add.status, 0, add.stderr);
  const id = JSON.parse(add.stdout).id;
  const deny = hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'node scripts/make-receipt.mjs' } });
  const out = JSON.parse(deny.stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, 'deny');
  assert.match(out.permissionDecisionReason, new RegExp(id));
  assert.equal(hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' } }).stdout, '');
  assert.equal(cli(p, ['guard', 'clear']).status, 0);
  assert.equal(hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'node scripts/make-receipt.mjs' } }).stdout, '');
});

test('hooks never fail closed on malformed input', () => {
  const p = tmpDir();
  const r = hook(p, 'PreToolUse', '{not json');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('diagnostics keep only needed fields: no prompt, command, first token, path or output (canaries)', () => {
  const p = tmpDir();
  hook(p, 'SessionStart', { source: 'startup' });
  hook(p, 'UserPromptSubmit', { prompt: 'CANARY_PROMPT_7f3 my key is ' + ['sk', 'ant', 'x'.repeat(24)].join('-') });
  const cmd = '/Users/jane-canary/private/bin/tool --token CANARY_TOKEN_7f3';
  hook(p, 'PreToolUse', { tool_name: 'Bash', tool_input: { command: cmd } });
  hook(p, 'PostToolUse', { tool_name: 'Bash', tool_input: { command: cmd }, tool_response: { stdout: 'CANARY_OUTPUT_7f3' } });
  hook(p, 'PostToolUseFailure', { tool_name: 'Read', tool_input: { file_path: 'C:\\Users\\jane-canary\\secret.txt' }, error: 'CANARY_ERR_7f3' });
  const hits = grepTree(storeOf(p), /CANARY|jane-canary|sk-ant|\/Users\/|\\Users\\/);
  assert.deepEqual(hits, []);
  const lines = fs.readFileSync(path.join(storeOf(p), 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(lines.length, 5);
  const allowed = new Set(['ts', 'event', 'session', 'tool', 'source', 'decision', 'id', 'outcome']);
  for (const l of lines) for (const k of Object.keys(l)) assert.ok(allowed.has(k), `unexpected diagnostic field ${k}`);
});
