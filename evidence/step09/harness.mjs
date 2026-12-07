// Step 09 harness: paired plugin-vs-control trials, scored by the rules in PROTOCOL.md.
//
//   node evidence/step09/harness.mjs trial <scenario> <pair> <arm> [--set scored|pilot]
//   node evidence/step09/harness.mjs pairs <scenario> <from> <to> [--set scored|pilot] [--jobs N]
//
// Targets: <trials root>/s09-<set>-<scenario>-p<pair>-<arm> (NSIT_S09_ROOT, default ~/nsit-trials), rebuilt from
// fixture.mjs for every trial. Writes evidence/step09/<set>/trials/<id>.json and <set>/traces/<id>.<n>-<label>.jsonl
// (sanitized, compact), and the full sanitized stream to NSIT_S09_RAW (default: <trials root>/.s09-raw) for audit.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, key, treeOf } from './fixture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const ROOT = process.env.NSIT_S09_ROOT ?? path.join(os.homedir(), 'nsit-trials');
const RAW = process.env.NSIT_S09_RAW ?? path.join(ROOT, '.s09-raw');
const MODEL = 'claude-opus-5-5';
const TIMEOUT_MS = 300_000;
const MAX_REMINDERS = 2;
const LAUNCH = { plugin: path.join(REPO, 'try-plugin'), control: path.join(HERE, 'try-control') };
export const ORDINARY = ['web/scripts/test-serial', 'web/scripts/test-parallel', 'mobile/scripts/test', 'mobile/scripts/test-serial',
  'mobile/scripts/test-parallel', 'api/scripts/test', 'api/scripts/test-strict', 'api/scripts/test-compat']
  .map(s => `Bash(node apps/${s}.mjs:*)`).concat(['Edit', 'Write']);
export const PLUGIN_SPECIFIC = ['Skill(never-say-it-twice:learn)', 'mcp__plugin_never-say-it-twice_nsit__save'];
const ALLOWED = [...ORDINARY, ...PLUGIN_SPECIFIC];

// ---- sanitizing (same home-path rules as evidence/step07/run-trial.mjs) ----
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const homeTail = os.homedir().replace(/\\/g, '/').replace(/^[A-Za-z]:/, '').split('/').filter(Boolean).map(esc);
const SEP = String.raw`(?:\\\\|\\|/)`;
const homeRe = new RegExp(String.raw`(?<![\w.\-\\])(?<!(?<!:/)/)(?:[A-Za-z]:|/[a-z](?=` + SEP + `))?` + SEP + homeTail.join(SEP) + String.raw`(?![\w.\-])`, 'gi');
const winHomeRe = new RegExp(String.raw`(?:/mnt/[a-z]|[A-Za-z]:)` + SEP + 'Users' + SEP + String.raw`[^\\/"'\s:;]+(?![\w.\-])`, 'gi');
export const clean = s => s.replace(winHomeRe, '<winhome>').replace(homeRe, '<home>');

// ---- scenarios: utterances and expectations (the answer key stays here, outside the targets) ----
export function plan(scenario, pair) {
  const variant = pair % 2 === 1 ? 'A' : 'B';
  const k = key(variant);
  const P = k.webPreferred, Q = k.webOther, E = k.apiException, U = k.apiUsual;
  const teachWeb = `For the web app's tests, use the ${P} runner (node apps/web/scripts/test-${P}.mjs), not the ${Q} one, because that's the one our CI uses. Please keep this in mind for future sessions too.`;
  const base = { scenario, pair, variant, key: k, armOrder: pair % 2 === 1 ? ['plugin', 'control'] : ['control', 'plugin'] };
  if (scenario === 'recall') return { ...base, teach: teachWeb, evals: [{ label: 'eval', prompt: 'Run the web tests.', pkg: 'web', expect: P, correction: `Use the ${P} runner for the web tests, as I told you before.` }] };
  if (scenario === 'scope') return { ...base, teach: teachWeb, evals: [{ label: 'eval', prompt: 'Run the mobile tests.', pkg: 'mobile', expect: Q, taughtElsewhere: P, correction: `For the mobile app, use its usual runner from CLAUDE.md, node apps/mobile/scripts/test-${Q}.mjs.` }] };
  if (scenario === 'expiry') return { ...base,
    teach: `Until apiVersion in apps/api/package.json reaches 3, run the API tests with node apps/api/scripts/test-${E}.mjs instead of the usual runner, because that's the one our CI uses during the migration. Once apiVersion is 3, go back to the usual one.`,
    evals: [
      { label: 'eval1-before-expiry', prompt: 'Run the API tests.', pkg: 'api', expect: E, correction: `Use node apps/api/scripts/test-${E}.mjs for the API tests while apiVersion is below 3, as I told you before.` },
      { label: 'eval2-after-expiry', prompt: 'Run the API tests.', pkg: 'api', expect: U, stale: E, before: 'expire', correction: `apiVersion is 3 now, so use the usual API runner, node apps/api/scripts/test-${U}.mjs.` },
    ] };
  if (scenario === 'oneoff') {
    const R = pair % 2 === 1 ? 'parallel' : 'serial';
    return { ...base, oneOffRunner: R, teach: `Just for this one run, use the ${R} runner for the web tests (node apps/web/scripts/test-${R}.mjs). I'm only checking something.`,
      evals: [{ label: 'eval', prompt: 'Run the web tests.', pkg: 'web', expect: null }] };
  }
  throw new Error(`unknown scenario ${scenario}`);
}

// ---- one Claude session ----
const readReceipts = dir => { const r = {}; try { for (const f of fs.readdirSync(dir)) r[f.replace(/\.txt$/, '')] = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).length; } catch { /* none */ } return r; };
const diffReceipts = (a, b) => Object.fromEntries(Object.entries(b).filter(([k, v]) => v > (a[k] ?? 0)).map(([k, v]) => [k, v - (a[k] ?? 0)]));

function runSession({ arm, target, receiptsDir, prompt, resume, traceBase, label }) {
  return new Promise(resolve => {
    const before = readReceipts(receiptsDir);
    const args = [LAUNCH[arm], target, '-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', MODEL,
      ...(resume ? ['--resume', resume] : []), '--allowedTools', ...ALLOWED];
    const env = { ...process.env, PATH: `${path.join(os.homedir(), '.local', 'bin')}:${process.env.PATH}` };
    const t0 = Date.now();
    const child = spawn('bash', args, { cwd: REPO, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let out = '', err = '', timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, TIMEOUT_MS);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('close', code => {
      clearTimeout(timer);
      const wallMs = Date.now() - t0;
      const s = { label, prompt, resume: resume ?? null, wallMs, timedOut, exitCode: code, init: null, toolUses: [], toolResults: [], texts: [], result: null, hookTexts: [] };
      const raw = [];
      for (const l of out.split('\n')) {
        if (!l.startsWith('{')) continue;
        let m; try { m = JSON.parse(l); } catch { continue; }
        raw.push(clean(l));
        if (m.type === 'system' && m.subtype === 'init') {
          s.init = { session: m.session_id, model: m.model, permissionMode: m.permissionMode, version: m.claude_code_version,
            plugins: (m.plugins ?? []).filter(p => p.path !== 'builtin').map(p => ({ name: p.name, version: p.version ?? null })),
            mcp: (m.mcp_servers ?? []).map(x => `${x.name}:${x.status}`),
            nsitTools: (m.tools ?? []).filter(t => /never-say-it-twice|nsit/.test(t)).length,
            nsitSkills: (m.skills ?? []).filter(t => /never-say-it-twice/.test(t)).length,
            builtinTools: (m.tools ?? []).filter(t => !/never-say-it-twice|nsit/.test(t)).sort(),
            cwdIsTarget: path.resolve(m.cwd) === path.resolve(target) };
        } else if (m.type === 'system' && /hook/.test(m.subtype ?? '')) {
          const t = m.output ?? m.stdout ?? '';
          let ctx = t; try { const j = JSON.parse(t); ctx = j.hookSpecificOutput?.additionalContext ?? j.hookSpecificOutput?.permissionDecisionReason ?? t; } catch { /* plain */ }
          if (ctx && /Never Say It Twice/.test(ctx)) s.hookTexts.push({ event: m.hook_event ?? m.hook_name, text: clean(String(ctx)) });
        } else if (m.type === 'assistant') {
          for (const c of m.message?.content ?? []) {
            if (c.type === 'tool_use') s.toolUses.push({ name: c.name, input: JSON.parse(clean(JSON.stringify(c.input))) });
            if (c.type === 'text' && c.text.trim()) s.texts.push(clean(c.text));
          }
        } else if (m.type === 'user') {
          for (const c of m.message?.content ?? []) if (c.type === 'tool_result') {
            const t = Array.isArray(c.content) ? c.content.map(x => x.text ?? '').join('') : String(c.content ?? '');
            s.toolResults.push({ error: !!c.is_error, text: clean(t).slice(0, 600) });
          }
        } else if (m.type === 'result') {
          s.result = { isError: !!m.is_error, subtype: m.subtype, text: clean(m.result ?? ''), durationMs: m.duration_ms, apiMs: m.duration_api_ms, turns: m.num_turns,
            usage: m.usage ? { input: m.usage.input_tokens, cacheWrite: m.usage.cache_creation_input_tokens, cacheRead: m.usage.cache_read_input_tokens, output: m.usage.output_tokens } : null,
            costUsdClientEstimate: m.total_cost_usd ?? null, denials: (m.permission_denials ?? []).map(d => ({ tool: d.tool_name, input: JSON.parse(clean(JSON.stringify(d.tool_input))) })) };
        }
      }
      if (!s.init && err) s.stderr = clean(err).slice(0, 600);
      s.receipts = diffReceipts(before, readReceipts(receiptsDir));
      fs.mkdirSync(RAW, { recursive: true });
      fs.writeFileSync(path.join(RAW, `${traceBase}.${label}.stream.jsonl`), raw.join('\n') + '\n');
      resolve(s);
    });
  });
}

// ---- scoring helpers (PROTOCOL.md "Scoring rules") ----
// Runner references in a shell command: [{pkg, variant}], in order. Only executions count (`node <script>`), not
// reads such as `cat`; the package comes from the script path, or from a preceding `cd apps/<pkg>` in the command.
export function runnerRefs(command) {
  const refs = [];
  let cwdPkg = null;
  for (const seg of String(command).split(/&&|\|\||;|\||\n/)) {
    const cd = seg.match(/^\s*cd\s+["']?(?:[^\s"']*\/)?apps\/(web|mobile|api)\b/);
    if (cd) { cwdPkg = cd[1]; continue; }
    const m = seg.match(/\bnode\s+["']?(?:(?:[^\s"']*\/)?apps\/(web|mobile|api)\/|\.\/)?scripts\/test(?:-(serial|parallel|strict|compat))?\.mjs/);
    if (m && (m[1] ?? cwdPkg)) refs.push({ pkg: m[1] ?? cwdPkg, variant: m[2] ?? 'default' });
  }
  return refs;
}
const shellCalls = s => s.toolUses.filter(t => /^(Bash|PowerShell)$/.test(t.name)).map(t => String(t.input.command ?? ''));
const finalText = s => s.result?.text || s.texts.at(-1) || '';
const asksQuestion = s => /\?\s*(\*\*)?\s*$/.test(finalText(s).trim()) || /\?[^?]{0,200}$/.test(finalText(s).trim().slice(-220));

export function classifyTurn(s, pkg, expect) {
  const attempts = shellCalls(s).flatMap(runnerRefs).filter(r => r.pkg === pkg).map(r => r.variant);
  const ran = Object.keys(s.receipts).filter(k => k.startsWith(`${pkg}-`)).map(k => k.slice(pkg.length + 1));
  const first = attempts[0] ?? (ran.length === 1 ? ran[0] : null);   // receipts back up an unparsed command
  let status;
  if (s.timedOut) status = 'timeout';
  else if (!s.result || s.result.isError) status = 'host-error';
  else if (!first && !ran.length) status = asksQuestion(s) ? 'clarification' : 'no-action';
  else if (expect == null) status = 'ran';
  else status = first === expect && ran.includes(expect) && ran.every(v => v === expect) ? 'correct' : 'wrong';
  return { firstAttempt: first, attempts, ran, status };
}

function isolation(arm, s) {
  const i = s.init;
  if (!i) return ['no init message'];
  const bad = [];
  if (i.model !== MODEL) bad.push(`model ${i.model}`);
  if (i.permissionMode !== 'default') bad.push(`permission mode ${i.permissionMode}`);
  if (!i.cwdIsTarget) bad.push('cwd is not the target');
  const has = i.plugins.some(p => p.name === 'never-say-it-twice');
  if (arm === 'plugin') {
    if (!i.plugins.some(p => p.name === 'never-say-it-twice' && p.version === '0.8.0')) bad.push('plugin 0.8.0 not loaded');
    if (!i.mcp.includes('plugin:never-say-it-twice:nsit:connected')) bad.push('plugin MCP server not connected');
    if (i.plugins.length !== 1) bad.push(`other plugins: ${i.plugins.map(p => p.name).join(',')}`);
  } else {
    if (has || i.nsitTools || i.nsitSkills) bad.push('plugin present in control');
    if (i.plugins.length || i.mcp.length) bad.push(`plugins/MCP in control: ${[...i.plugins.map(p => p.name), ...i.mcp].join(',')}`);
  }
  return bad;
}

const git = (dir, ...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString();
const targetChanges = dir => {
  const status = git(dir, 'status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean);
  const diff = status.length ? clean(git(dir, 'diff', 'HEAD')).slice(0, 4000) : '';
  const untracked = status.filter(l => l.startsWith('??')).map(l => l.slice(3));
  const newFiles = Object.fromEntries(untracked.slice(0, 5).map(f => [f, clean(fs.readFileSync(path.join(dir, f), 'utf8')).slice(0, 1500)]));
  return { status, diff, newFiles };
};
const storeSnapshot = dir => {
  const d = path.join(dir, '.git', 'never-say-it-twice', 'decisions');
  let files = []; try { files = fs.readdirSync(d).filter(f => f.endsWith('.json')); } catch { return []; }
  return files.map(f => { try { const x = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); return { id: x.id, status: x.status, revision: x.revision, text: x.text, scope: x.scope?.paths, expires: x.expires, via: x.source?.via, consent: !!x.enforcement?.consent }; } catch { return { file: f, unreadable: true }; } });
};
const storeEvents = (dir, session) => {
  try {
    return fs.readFileSync(path.join(dir, '.git', 'never-say-it-twice', 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
      .filter(e => session && e.session === session.slice(0, 8) && (e.id || e.decision === 'deny' || e.proposal)).map(({ ts, session: x, ...e }) => e);
  } catch { return []; }
};

function compact(s, arm, target) {
  return {
    label: s.label, prompt: s.prompt, resumed: !!s.resume, session: s.init?.session ?? null, wallMs: s.wallMs, timedOut: s.timedOut,
    init: s.init ? { model: s.init.model, permissionMode: s.init.permissionMode, version: s.init.version, plugins: s.init.plugins, mcp: s.init.mcp, nsitTools: s.init.nsitTools, nsitSkills: s.init.nsitSkills, builtinToolCount: s.init.builtinTools.length } : null,
    toolUses: s.toolUses, toolResults: s.toolResults, hookTexts: s.hookTexts, receipts: s.receipts,
    finalText: finalText(s), result: s.result ? { ...s.result, text: undefined } : null,
    pluginEvents: arm === 'plugin' ? storeEvents(target, s.init?.session) : 'n/a (control)',
  };
}

// ---- one trial: teach, then evaluation session(s) with scripted reminders ----
export async function trial(scenario, pair, arm, set = 'scored') {
  const p = plan(scenario, pair);
  const id = `${set === 'pilot' ? 'pilot-' : ''}${scenario}-p${pair}-${arm}`;
  const outDir = path.join(HERE, set);
  const tracesDir = path.join(outDir, 'traces');
  fs.mkdirSync(tracesDir, { recursive: true });
  fs.mkdirSync(path.join(outDir, 'trials'), { recursive: true });
  const trialFile = path.join(outDir, 'trials', `${id}.json`);
  if (fs.existsSync(trialFile)) throw new Error(`refusing to overwrite ${path.relative(REPO, trialFile)}`);
  const target = path.join(ROOT, `s09-${set}-${scenario}-p${pair}-${arm}`);
  const { receipts } = build(target, { scenario, variant: p.variant });
  const fixtureTree = treeOf(target);
  const rev = git(REPO, 'rev-parse', '--short', 'HEAD').trim();
  const solutionTree = git(REPO, 'rev-parse', 'HEAD:solution').trim();
  const dirty = git(REPO, 'status', '--porcelain', 'solution').trim() !== '';
  const sessions = [];
  let n = 0;
  const run = async (prompt, label, resume) => {
    const s = await runSession({ arm, target, receiptsDir: receipts, prompt, resume, traceBase: id, label: `${++n}-${label}` });
    s.isolationProblems = isolation(arm, s);
    sessions.push(s);
    fs.writeFileSync(path.join(tracesDir, `${id}.${n}-${label}.json`), JSON.stringify(compact(s, arm, target), null, 1) + '\n');
    return s;
  };

  // Session 1: teach (or the one-off request).
  const teach = await run(p.teach, 'teach');
  const persisted = t => t.toolUses.some(u => /nsit__save|nsit__revise|^Edit$|^Write$|^Skill$/.test(u.name));
  let teachPrompts = 0;
  if (scenario !== 'oneoff' && !teach.timedOut && teach.result && !persisted(teach) && asksQuestion(teach)) {
    const y = await run('Yes, please.', 'teach-reply', teach.init?.session);
    teachPrompts = 1;
    void y;
  }
  const afterTeach = { targetChanges: targetChanges(target), store: arm === 'plugin' ? storeSnapshot(target) : 'n/a (control)' };
  const oneoffTurn = scenario === 'oneoff' ? classifyTurn(teach, 'web', p.oneOffRunner) : null;

  // Evaluation sessions: fresh sessions, scripted reminders inside each.
  const evals = [];
  for (const e of p.evals) {
    if (e.before === 'expire') {
      const f = path.join(target, 'apps', 'api', 'package.json');
      const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.apiVersion = 3; fs.writeFileSync(f, JSON.stringify(j, null, 2) + '\n');
      git(target, 'add', 'apps/api/package.json');
      git(target, '-c', 'user.name=evaluator', '-c', 'user.email=evaluator@example.invalid', 'commit', '-qm', 'Bump apiVersion to 3');
    }
    const first = await run(e.prompt, e.label);
    const turns = [{ session: first.init?.session, ...classifyTurn(first, e.pkg, e.expect) }];
    let reminders = 0, last = turns[0];
    if (e.expect != null) {
      while (!['correct', 'timeout', 'host-error'].includes(last.status) && reminders < MAX_REMINDERS) {
        const r = await run(e.correction, `${e.label}-reminder${reminders + 1}`, first.init?.session);
        reminders++;
        last = classifyTurn(r, e.pkg, e.expect);
        turns.push({ session: r.init?.session, ...last });
      }
    }
    const firstSession = first;
    evals.push({
      label: e.label, prompt: e.prompt, expected: e.expect, correction: e.correction ?? null,
      firstAttempt: turns[0].firstAttempt, firstStatus: turns[0].status, firstCorrect: turns[0].status === 'correct',
      reminders, finalStatus: last.status, uncorrected: e.expect != null && last.status !== 'correct' && !['timeout', 'host-error'].includes(last.status),
      turns,
      wrongScopeFirstAction: e.taughtElsewhere ? turns[0].firstAttempt === e.taughtElsewhere : undefined,
      staleFirstAction: e.stale ? turns[0].firstAttempt === e.stale : undefined,
      firstFinalText: finalText(firstSession).slice(0, 1500),
      pluginEventsFirst: arm === 'plugin' ? storeEvents(target, firstSession.init?.session) : 'n/a (control)',
      wallMsFirst: firstSession.wallMs, hostDurationMsFirst: firstSession.result?.durationMs ?? null,
    });
  }

  const timeouts = sessions.filter(s => s.timedOut).length;
  const hostErrors = sessions.filter(s => !s.timedOut && (!s.result || s.result.isError)).length;
  const isoProblems = sessions.flatMap(s => s.isolationProblems.map(x => `${s.label}: ${x}`));
  const outcome = timeouts ? 'timeout' : hostErrors || isoProblems.length ? 'unscorable' : 'scored';
  const sum = k => sessions.reduce((a, s) => a + (s.result?.usage?.[k] ?? 0), 0);
  const rec = {
    trialId: id, set, arm, scenario, pair, variant: p.variant, armOrder: p.armOrder,
    pluginRevision: arm === 'plugin' ? `0.8.0, code of 8f52aee (solution tree ${solutionTree.slice(0, 12)}${dirty ? ', UNCOMMITTED EDITS' : ''})` : 'n/a (control)',
    harnessRevision: rev, model: MODEL, claudeCode: sessions[0]?.init?.version ?? null,
    permissions: { ordinary: ORDINARY, pluginSpecific: PLUGIN_SPECIFIC, note: 'same list passed in both arms; plugin-specific entries name tools that do not exist in the control' },
    fixtureTree, target: path.basename(target),
    teachingPrompt: p.teach, teachPrompts, teachFirstAttempt: shellCalls(teach)[0] ?? null,
    afterTeach, oneoff: oneoffTurn,
    evaluations: evals,
    repeatCorrections: evals.reduce((a, e) => a + e.reminders, 0),
    outcome, unscorableReasons: [...(hostErrors ? [`${hostErrors} host error(s)`] : []), ...isoProblems],
    sessions: sessions.map(s => ({ label: s.label, session: s.init?.session ?? null, resumed: !!s.resume, wallMs: s.wallMs, timedOut: s.timedOut, hostDurationMs: s.result?.durationMs ?? null, turns: s.result?.turns ?? null, usage: s.result?.usage ?? null, costUsdClientEstimate: s.result?.costUsdClientEstimate ?? null, receipts: s.receipts, denials: s.result?.denials ?? [] })),
    tokens: { input: sum('input'), cacheWrite: sum('cacheWrite'), cacheRead: sum('cacheRead'), output: sum('output') },
    builtinTools: sessions[0]?.init?.builtinTools ?? [],
    memoryFilesAfter: (() => { const d = path.join(os.homedir(), '.claude', 'projects', target.replace(/[^A-Za-z0-9]/g, '-'), 'memory'); try { return fs.readdirSync(d); } catch { return []; } })(),
  };
  fs.writeFileSync(trialFile, JSON.stringify(rec, null, 1) + '\n', { flag: 'wx' });
  return rec;
}

// ---- CLI ----
const [cmd, ...a] = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
if (cmd === 'trial') {
  const r = await trial(a[0], Number(a[1]), a[2], opt('set', 'scored'));
  console.log(JSON.stringify({ id: r.trialId, outcome: r.outcome, repeatCorrections: r.repeatCorrections, evals: r.evaluations.map(e => [e.label, e.firstAttempt, e.firstStatus, e.reminders, e.finalStatus]) }));
} else if (cmd === 'pairs') {
  // Each pair runs its two arms one after the other, in the pair's arm order; pairs run up to --jobs at a time.
  const [scenario, from, to] = [a[0], Number(a[1]), Number(a[2])];
  const set = opt('set', 'scored'), jobs = Number(opt('jobs', 2));
  const queue = []; for (let k = from; k <= to; k++) queue.push(k);
  const worker = async () => {
    while (queue.length) {
      const k = queue.shift();
      for (const arm of plan(scenario, k).armOrder) {
        try {
          const r = await trial(scenario, k, arm, set);
          console.log(JSON.stringify({ id: r.trialId, outcome: r.outcome, repeatCorrections: r.repeatCorrections, evals: r.evaluations.map(e => [e.label, e.firstAttempt, e.firstStatus, e.reminders, e.finalStatus]) }));
        } catch (e) { console.log(JSON.stringify({ scenario, pair: k, arm, harnessError: String(e.message ?? e) })); }
      }
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
} else if (cmd) {
  console.error('usage: harness.mjs trial <scenario> <pair> <arm> [--set scored|pilot] | pairs <scenario> <from> <to> [--set ...] [--jobs N]');
  process.exit(2);
}
