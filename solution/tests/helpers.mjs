import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'nsit.mjs');

export function tmpDir(prefix = 'nsit-') { return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix))); }

const cleanEnv = extra => { const e = { ...process.env, ...extra }; delete e.CLAUDE_PROJECT_DIR; return e; };

export function cli(project, args, { input, env } = {}) {
  return spawnSync(process.execPath, [BIN, ...args, '--project', project], { input, encoding: 'utf8', env: cleanEnv(env) });
}

export function cliAsync(project, args, { env } = {}) {
  return new Promise(resolve => {
    const c = spawn(process.execPath, [BIN, ...args, '--project', project], { env: cleanEnv(env) });
    let stdout = '', stderr = '';
    c.stdout.on('data', d => { stdout += d; });
    c.stderr.on('data', d => { stderr += d; });
    c.on('close', status => resolve({ status, stdout, stderr }));
  });
}

export function hook(project, event, input, env) {
  const body = typeof input === 'string' ? input : JSON.stringify({ session_id: 'test-session', cwd: project, ...input });
  return spawnSync(process.execPath, [BIN, 'hook', event], { input: body, encoding: 'utf8', cwd: project, env: { ...cleanEnv(), ...env } });
}

export function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

// Non-git temp folders keep their store in <folder>/.claude/never-say-it-twice.
export const storeOf = project => path.join(project, '.claude', 'never-say-it-twice');

// Every file under dir whose bytes match re (as latin1, so binary files are covered too).
export function grepTree(dir, re) {
  const hits = [];
  const walk = d => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (re.test(fs.readFileSync(f).toString('latin1'))) hits.push(path.relative(dir, f));
    }
  };
  walk(dir);
  return hits;
}
