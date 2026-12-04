import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { segments, matchGuard } from '../scripts/nsit.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'nsit.mjs');
const guard = { id: 'g1', command: 'node scripts/make-receipt.mjs', reason: 'fixture', enabled: true };

function tmpProject() { return fs.mkdtempSync(path.join(os.tmpdir(), 'nsit-')); }
function hook(event, input) {
  return spawnSync(process.execPath, [BIN, 'hook', event], { input: JSON.stringify(input), encoding: 'utf8' });
}

test('segments normalise ./ prefixes, backslashes and chained commands', () => {
  assert.deepEqual(segments('cd x && node ./scripts\\make-receipt.mjs  --a'), ['cd x', 'node scripts/make-receipt.mjs --a']);
});

test('guard matches only the guarded command, only for Bash', () => {
  assert.equal(matchGuard([guard], 'Bash', { command: 'node scripts/make-receipt.mjs' }).id, 'g1');
  assert.equal(matchGuard([guard], 'Bash', { command: 'cd . && node ./scripts/make-receipt.mjs' }).id, 'g1');
  assert.equal(matchGuard([guard], 'Bash', { command: 'node scripts/make-receipt.mjs.bak' }), null);
  assert.equal(matchGuard([guard], 'Bash', { command: 'node scripts/other.mjs' }), null);
  assert.equal(matchGuard([guard], 'Write', { command: 'node scripts/make-receipt.mjs' }), null);
  assert.equal(matchGuard([{ ...guard, enabled: false }], 'Bash', { command: 'node scripts/make-receipt.mjs' }), null);
});

test('guard add refuses without explicit --yes', () => {
  const p = tmpProject();
  const r = spawnSync(process.execPath, [BIN, 'guard', 'add', '--project', p, '--command', 'node x.mjs', '--reason', 'r'], { encoding: 'utf8' });
  assert.equal(r.status, 3);
  assert.equal(fs.existsSync(path.join(p, '.claude/never-say-it-twice/guards.json')), false);
});

test('PreToolUse denies a guarded command and passes others; log holds no command text', () => {
  const p = tmpProject();
  spawnSync(process.execPath, [BIN, 'guard', 'add', '--project', p, '--command', 'node scripts/make-receipt.mjs', '--reason', 'fixture', '--yes']);
  const deny = hook('PreToolUse', { cwd: p, session_id: 's', tool_name: 'Bash', tool_input: { command: 'node scripts/make-receipt.mjs SECRETVALUE' } });
  assert.equal(JSON.parse(deny.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const pass = hook('PreToolUse', { cwd: p, session_id: 's', tool_name: 'Bash', tool_input: { command: 'ls' } });
  assert.equal(pass.stdout, '');
  const log = fs.readFileSync(path.join(p, '.claude/never-say-it-twice/events.jsonl'), 'utf8');
  assert.doesNotMatch(log, /SECRETVALUE|make-receipt/);
});

test('hooks never fail closed on malformed input', () => {
  const r = spawnSync(process.execPath, [BIN, 'hook', 'PreToolUse'], { input: '{not json', encoding: 'utf8', cwd: tmpProject() });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('UserPromptSubmit logs prompt length, never prompt text', () => {
  const p = tmpProject();
  // Fake token built at runtime so the repo's secret scanner never sees a literal key shape.
  const fake = ['sk', 'ant', 'x'.repeat(24)].join('-');
  hook('UserPromptSubmit', { cwd: p, session_id: 'abc', prompt: `my token is ${fake}` });
  const log = fs.readFileSync(path.join(p, '.claude/never-say-it-twice/events.jsonl'), 'utf8');
  assert.match(log, /"promptChars":\d+/);
  assert.doesNotMatch(log, /sk-ant/);
});
