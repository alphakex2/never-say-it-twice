// Step 08 cost benchmark for the file-per-decision store.
// usage: node evidence/step08/bench.mjs <scratch-dir> [--samples N] [--sizes 0,300,10000] [--label name] [--plugin <solution dir>]
//
// For each store size, a disposable git project (apps/web, apps/mobile, apps/api) gets synthetic decisions written
// straight to disk: one relevant web rule (apps/web/**, test, json-number end condition) and the rest scoped to
// other packages (apps/pkgN/**), a quarter of them with an end condition. Every sample is a fresh `node nsit.mjs
// hook <Event>` process, as Claude Code runs it, with a new session id (a fresh session's first request: nothing
// "already told"). Measures wall time per process, injected bytes (additionalContext / permissionDecisionReason), and
// how many decision files each hook read (an fs preload counts readFileSync on decisions/*.json).
// Output: JSON on stdout (machine details, per-cell samples summary). No paths of this machine in the output.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const base = path.resolve(args[0]);
const SAMPLES = Number(opt('samples', 25));
const SIZES = opt('sizes', '0,300,10000').split(',').map(Number);
const PLUGIN = path.resolve(opt('plugin', path.join(here, '..', '..', 'solution')));
const NSIT = path.join(PLUGIN, 'scripts', 'nsit.mjs');
fs.mkdirSync(base, { recursive: true });

// Preload: count decision-file reads and directory listings, written to $NSIT_BENCH_COUNT at exit.
const preload = path.join(base, 'count-reads.mjs');
fs.writeFileSync(preload, `import fs from 'node:fs';
const n = { decisionReads: 0, decisionListings: 0 };
const rf = fs.readFileSync, rd = fs.readdirSync;
fs.readFileSync = function (p, ...a) { if (/[\\\\/]decisions[\\\\/]d_[a-z2-7]{10}\\.json$/.test(String(p))) n.decisionReads++; return rf.call(this, p, ...a); };
fs.readdirSync = function (p, ...a) { if (/[\\\\/]decisions$/.test(String(p))) n.decisionListings++; return rd.call(this, p, ...a); };
process.on('exit', () => { if (process.env.NSIT_BENCH_COUNT) fs.writeFileSync(process.env.NSIT_BENCH_COUNT, JSON.stringify(n)); });
`);

const ALPHA = 'abcdefghijklmnopqrstuvwxyz234567';
const idOf = i => 'd_' + Array.from({ length: 10 }, (_, k) => ALPHA[Math.floor(i / 32 ** k) % 32]).join('');

function makeProject(size) {
  const p = path.join(base, `store-${size}`);
  fs.rmSync(p, { recursive: true, force: true });
  for (const a of ['web', 'mobile', 'api']) {
    fs.mkdirSync(path.join(p, 'apps', a, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(p, 'apps', a, 'package.json'), JSON.stringify({ name: a, ...(a === 'web' ? { testRunnerVersion: 1 } : {}) }));
  }
  spawnSync('git', ['init', '-q'], { cwd: p });
  const dir = path.join(p, '.git', 'never-say-it-twice', 'decisions');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(p, '.git', 'never-say-it-twice', 'project.json'), JSON.stringify({ schema: 1, projectId: '00000000-0000-4000-8000-000000000000', kind: 'git', createdAt: '2026-01-01T00:00:00.000Z' }));
  const t = '2026-01-01T00:00:00.000Z';
  const rec = (i, extra) => ({ schema: 1, id: idOf(i), revision: 1, status: 'active', text: `Synthetic rule ${i}: run the pkg${i % 100} tests with --flag-${i}`, reason: `synthetic reason ${i}`,
    source: { by: 'user', via: 'conversation' }, scope: { paths: [`apps/pkg${i % 100}/**`], operations: ['test'] }, expires: null,
    enforcement: { consent: false, mode: 'advisory' }, createdAt: t, updatedAt: t, history: [], ...extra });
  for (let i = 1; i < size; i++) {
    const e = i % 4 === 0 ? { expires: { kind: 'json-number', file: 'apps/web/package.json', pointer: '/testRunnerVersion', op: '>=', value: 2 } } : {};
    fs.writeFileSync(path.join(dir, `${idOf(i)}.json`), JSON.stringify(rec(i, e)));
  }
  if (size > 0) fs.writeFileSync(path.join(dir, `${idOf(0)}.json`), JSON.stringify(rec(0, { text: 'For the web tests use the legacy runner', reason: 'the default runner skips timezone checks',
    scope: { paths: ['apps/web/**'], operations: ['test'] }, expires: { kind: 'json-number', file: 'apps/web/package.json', pointer: '/testRunnerVersion', op: '>=', value: 2 } })));
  return p;
}

const CASES = [
  ['node startup (floor)', null, null],
  ['SessionStart', 'SessionStart', { source: 'startup' }],
  ['prompt, relevant ("Run the web tests.")', 'UserPromptSubmit', { prompt: 'Run the web tests.' }],
  ['prompt, unrelated ("What does this repo do?")', 'UserPromptSubmit', { prompt: 'What does this repo do?' }],
  ['shell, relevant (node apps/web/scripts/test.mjs)', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'node apps/web/scripts/test.mjs' } }],
  ['shell, unrelated (ls)', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' } }],
  ['non-shell tool (Read)', 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: 'README.md' } }],
];

const q = (xs, f) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(f * s.length) - 1)]; };
const r1 = x => Math.round(x * 10) / 10;
const results = [];
for (const size of SIZES) {
  const p = makeProject(size);
  const countFile = path.join(base, 'count.json');
  for (const [label, event, body] of CASES) {
    const ms = [], bytes = [], reads = [], listings = [];
    for (let i = 0; i < SAMPLES + 2; i++) {
      fs.rmSync(countFile, { force: true });
      const input = JSON.stringify({ session_id: crypto.randomUUID(), cwd: p, ...body });
      const t0 = process.hrtime.bigint();
      const r = event
        ? spawnSync(process.execPath, ['--import', `file://${preload}`, NSIT, 'hook', event], { input, cwd: p, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: p, NSIT_BENCH_COUNT: countFile } })
        : spawnSync(process.execPath, ['-e', ''], { encoding: 'utf8' });
      const t = Number(process.hrtime.bigint() - t0) / 1e6;
      if (i < 2) continue;                                   // warm-up: file cache, first git/fs touches
      if (r.status !== 0) throw new Error(`${label}: exit ${r.status} ${r.stderr}`);
      ms.push(t);
      let out = {};
      try { out = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput ?? {} : {}; } catch { /* none */ }
      bytes.push(Buffer.byteLength(out.additionalContext ?? out.permissionDecisionReason ?? ''));
      try { const c = JSON.parse(fs.readFileSync(countFile, 'utf8')); reads.push(c.decisionReads); listings.push(c.decisionListings); } catch { reads.push(0); listings.push(0); }
    }
    results.push({ size, case: label, samples: ms.length, medianMs: r1(q(ms, 0.5)), p95Ms: r1(q(ms, 0.95)), minMs: r1(Math.min(...ms)), maxMs: r1(Math.max(...ms)),
      injectedBytesMedian: q(bytes, 0.5), injectedBytesMax: Math.max(...bytes), decisionFilesReadMedian: q(reads, 0.5), decisionListingsMedian: q(listings, 0.5) });
    process.stderr.write(`${size}\t${label}\t${r1(q(ms, 0.5))} ms\n`);
  }
}
const cpus = os.cpus();
let osName = `${os.type()} ${os.release()}`;
try { const r = fs.readFileSync('/etc/os-release', 'utf8'); osName = `${r.match(/^PRETTY_NAME="?([^"\n]+)/m)?.[1]} (kernel ${os.release()})`; } catch { /* not Linux */ }
let fsType = null;
try { fsType = spawnSync('stat', ['-f', '-c', '%T', base], { encoding: 'utf8' }).stdout.trim(); } catch { /* unknown */ }
console.log(JSON.stringify({
  label: opt('label', null),
  machine: { os: osName, cpu: cpus[0]?.model, logicalCpus: cpus.length, memoryGiB: Math.round(os.totalmem() / 2 ** 30), node: process.version, storeFilesystem: fsType },
  samplesPerCell: SAMPLES, warmupPerCell: 2, results,
}, null, 1));
