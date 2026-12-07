// Scoped recall: which active decisions apply to this request, by project (the store), package path and
// operation, and are they in force in this checkout right now?
//
// - UserPromptSubmit: if the prompt names a package ("the web tests") and an operation ("tests"), the matching
//   decisions are injected before Claude's first tool call, so they can shape the first test invocation.
//   A prompt that names no package ("Run the tests") gets only project-wide decisions; package-specific ones wait.
// - PreToolUse (shell): once a command shows the target (a path such as apps/web/..., `cd apps/web`, `-w web`),
//   the deferred decisions for that package are injected then.
// - Each session sees each decision once. If its evidence changes (the marker moves, the file breaks), the session
//   is told again: in force, ended, or withheld. Nothing about validity is cached; only what was already said.
//
//   <storeDir>/sessions.json   { <session8>: { ts, seen: { <id>: <fingerprint> } } }   12 hours, 50 sessions max
import fs from 'node:fs';
import path from 'node:path';
import { listDecisions, writeAtomic, withLock } from './store.mjs';
import { evaluate, inForce, describeCondition } from './expiry.mjs';
import { consentStatus } from './guard.mjs';
import { origin, reasonText } from './ops.mjs';

// ---------- packages ----------

// Package folders: any folder up to two levels down with a package.json (apps/web, packages/ui, server).
export function findPackages(projectDir) {
  const out = [];
  const skip = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.claude']);
  const look = (rel, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(projectDir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || skip.has(e.name) || e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const pj = path.join(projectDir, r, 'package.json');
      if (fs.existsSync(pj)) {
        let name = null;
        try { name = JSON.parse(fs.readFileSync(pj, 'utf8')).name ?? null; } catch { /* a broken package.json still marks a package */ }
        out.push({ dir: r, names: [...new Set([e.name, name].filter(Boolean).map(n => String(n).toLowerCase().replace(/^@[^/]+\//, '')))] });
      }
      if (depth < 2) look(r, depth + 1);
    }
  };
  look('', 1);
  return out;
}

// ---------- operations ----------

const OPERATIONS = {
  test: /\b(tests?|testing|specs?|jest|vitest|mocha)\b/i,
  build: /\b(build|builds|building|compile)\b/i,
  lint: /\b(lint|linting|eslint)\b/i,
  deploy: /\b(deploy|deploys|deploying|release)\b/i,
  start: /\b(start|serve|dev server)\b/i,
};
export function operationsOf(text) {
  return Object.entries(OPERATIONS).filter(([, re]) => re.test(String(text ?? ''))).map(([k]) => k);
}

// ---------- targets ----------

const escape = s => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
export function globToRegex(glob) {
  const g = String(glob).replace(/\\/g, '/').replace(/^\.\//, '');
  return new RegExp('^' + g.split('**').map(part => part.split('*').map(escape).join('[^/]*')).join('.*') + '$');
}
// Does a scope cover anything in this package folder?
export function scopeCovers(paths, pkgDir) {
  return paths.some(p => {
    if (p === '**' || p === '**/*') return true;
    const re = globToRegex(p);
    return re.test(`${pkgDir}/`) || re.test(`${pkgDir}/x`) || re.test(pkgDir);
  });
}

export function packagesInPrompt(prompt, pkgs) {
  const t = String(prompt ?? '').toLowerCase();
  return pkgs.filter(p => p.names.some(n => new RegExp(`(^|[^a-z0-9_-])${escape(n)}([^a-z0-9_-]|$)`).test(t)) || t.includes(`${p.dir}/`) || t.includes(p.dir));
}

export function packagesInCommand(command, cwdRel, pkgs) {
  // A Bash-escaped space (`cd apps/my\ web`) is a space; any other backslash is a Windows separator.
  const c = String(command ?? '').replace(/\\ /g, ' ').replace(/\\/g, '/');
  const hits = new Set();
  for (const p of pkgs) {
    const d = escape(p.dir);
    if (new RegExp(`(^|[\\s"'=/.])${d}(/|[\\s"']|$)`).test(c)) hits.add(p);
    for (const n of p.names) if (new RegExp(`(--workspace[= ]|-w |--filter[= ]|--prefix[= ])["']?(${escape(n)}|${d})(\\s|["']|$)`).test(c)) hits.add(p);
  }
  if (cwdRel) for (const p of pkgs) if (cwdRel === p.dir || cwdRel.startsWith(`${p.dir}/`)) hits.add(p);
  return [...hits];
}

// Operations a decision is about: its own scope.operations, else what its text says, else any.
const decisionOps = d => (d.scope.operations?.length ? d.scope.operations : operationsOf(d.text));
const projectWide = d => d.scope.paths.some(p => p === '**' || p === '**/*');

// Active decisions that apply to these packages and operations. With no package resolved, only project-wide ones.
// From a command (fromCommand), a project-wide decision counts only if it names that operation: project-wide
// rules with no operation are told once per session at the prompt, not again on the first shell command.
export function applicable(decisions, pkgs, ops, { fromCommand = false } = {}) {
  return decisions.filter(d => {
    if (d.source?.via === 'guard' && !d.expires) return false;  // plain guard records speak through PreToolUse
    const dops = decisionOps(d);
    if (dops.length && ops.length && !dops.some(o => ops.includes(o))) return false;
    if (dops.length && !ops.length) return false;
    if (projectWide(d)) return !fromCommand || dops.length > 0;
    return pkgs.some(p => scopeCovers(d.scope.paths, p.dir));
  });
}

// ---------- session memory of what was already said ----------

const SESSION_MAX_MS = 12 * 60 * 60 * 1000;
const sessionsFile = storeDir => path.join(storeDir, 'sessions.json');
function loadSessions(storeDir) { try { return JSON.parse(fs.readFileSync(sessionsFile(storeDir), 'utf8')); } catch { return {}; } }

// Calls fn(seen) with the session's map { id: fingerprint } and saves whatever fn changed.
function withSession(storeDir, session, fn) {
  try { return withSessionSaved(storeDir, session, fn); } catch (e) {
    // The store can be read but not written (owned by another user, read-only mount, disk full) or is busy: still
    // say what applies now. Without session memory it may be said again on the next prompt; `doctor` reports why.
    if (e?.code && !['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'locked'].includes(e.code)) throw e;
    return fn({});
  }
}
function withSessionSaved(storeDir, session, fn) {
  return withLock(storeDir, 'sessions', () => {
    const all = loadSessions(storeDir);
    const cutoff = Date.now() - SESSION_MAX_MS;
    for (const [k, v] of Object.entries(all)) if (!(Date.parse(v.ts) > cutoff)) delete all[k];
    const s = all[session] ?? { ts: new Date().toISOString(), seen: {} };
    const r = fn(s.seen);
    s.ts = new Date().toISOString();
    all[session] = s;
    const kept = Object.entries(all).sort((a, b) => b[1].ts.localeCompare(a[1].ts)).slice(0, 50);
    writeAtomic(sessionsFile(storeDir), Object.fromEntries(kept));
    return r;
  });
}

// ---------- what to say ----------

function line(d, v) {
  const cond = v.state === 'valid' ? ` [in force: ${v.detail}]` : '';
  const mode = consentStatus(d).effective ? `guard${d.enforcement.alternative ? `; allowed instead: ${d.enforcement.alternative}` : ''}` : 'advisory';
  // An inferred lesson says where it came from and whether the user agreed: without this a fresh session sees only
  // "inferred" and treats a confirmed lesson as a pending guess (Step 08 reproduction).
  const from = d.source?.inferred ? ` Origin: ${origin(d)}` + (d.source.confirmedBy ? '; it is an agreed rule, not a pending proposal.' : '.') : '';
  return `- ${d.id} (${d.scope.paths.join(', ')}; ${mode}): ${d.text}. Why: ${reasonText(d)}${cond}${from}`;
}
const endedLine = (d, v) => `- ${d.id} no longer applies: ${v.detail}. Do not follow it ("${d.text}"); use the project's normal command. Mention ${d.id} if you explain the choice.`;
const withheldLine = (d, v) => `- ${d.id} is withheld: its end condition (${describeCondition(d.expires)}) cannot be checked because ${v.detail}. Do not rely on it ("${d.text}"); if it matters, ask the user.`;

// The context to add for this session now (or '' if nothing new), plus one record per decision for diagnostics.
// `targets`: decisions that apply to what is being asked or run. Every decision this session already saw is also
// re-evaluated, so a change in its evidence is reported even when the current request is about something else.
// `active`: the caller's list of active decisions (one read of the store per hook); read here if not given.
export function recallContext(storeDir, projectDir, session, targets, active = listDecisions(storeDir)) {
  const byId = new Map(active.map(d => [d.id, d]));
  return withSession(storeDir, session, seen => {
    const consider = new Map(targets.map(d => [d.id, d]));
    for (const id of Object.keys(seen)) {
      if (byId.has(id)) consider.set(id, byId.get(id));
      else delete seen[id];                                   // forgotten or retired since
    }
    const said = [], records = [];
    for (const d of consider.values()) {
      const v = evaluate(d, projectDir);
      if (seen[d.id] === v.fingerprint) continue;              // nothing new to say
      const before = seen[d.id];
      seen[d.id] = v.fingerprint;
      if (inForce(v)) said.push(line(d, v));
      else if (v.state === 'expired') said.push(endedLine(d, v));
      else said.push(withheldLine(d, v));
      records.push({ id: d.id, validity: v.state, action: inForce(v) ? 'inject' : v.state === 'expired' ? 'expired-notice' : 'withheld', ...(before ? { reconsidered: true } : {}) });
    }
    return {
      text: said.length ? `Never Say It Twice: remembered decisions for this request (checked against this checkout just now):\n${said.join('\n')}` : '',
      records,
    };
  });
}
