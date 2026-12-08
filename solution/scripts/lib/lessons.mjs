// Learning from a mistake: a shell command (Bash or PowerShell) fails, then a different command for the same task succeeds in the same
// session. That pair becomes one *proposed* lesson: inferred, scoped, with minimal evidence (the two commands, when,
// how often). A proposal is never active and never enforced. It becomes an advisory decision only when the user
// confirms it in words sent after it was proposed (see prompts.mjs). Failures, however many, never create a guard.
//
//   <storeDir>/pending-failure.json   { <session8>: { ts, command } }   the last failed command per session, for
//                                      10 minutes at most, removed once it has been paired or has expired.
import fs from 'node:fs';
import path from 'node:path';
import { redact } from './redact.mjs';
import { splitSegments, words } from './guard.mjs';
import { addDecision, reviseDecision as revise, withLock, writeAtomic, wasRejected, listDecisions } from './store.mjs';

const PENDING_MS = 10 * 60 * 1000;
// Inspection commands fail and succeed for reasons that teach nothing about the project.
const IGNORE = new Set(['ls', 'cat', 'head', 'tail', 'grep', 'rg', 'find', 'echo', 'pwd', 'cd', 'which', 'type', 'test', 'git', 'dir', 'stat', 'wc', 'sleep', 'true', 'false']);
const WEAK = new Set(['run', 'the', 'and', 'node', 'npm', 'npx', 'pnpm', 'yarn', 'mjs', 'js', 'cjs', 'ts', 'scripts', 'script', 'src']);

// The command that did the work: the last segment of a chain (`cd apps/web && npm test` -> `npm test`). Split with
// the shell's own quoting rules (the guard's tokenizer), so `node "a;b.mjs"` is one segment.
export function mainSegment(command, shell = 'bash') {
  const segs = splitSegments(String(command ?? ''), shell).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
  return segs.at(-1) ?? '';
}

const program = seg => (seg.split(' ')[0] ?? '').replace(/^.*[\\/]/, '').toLowerCase();
const taskWords = seg => new Set(seg.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !WEAK.has(w)));

// Same task: same program, at least one meaningful word in common, and not the same command (a plain retry
// that passes is a flaky run, not a lesson).
export function sameTask(failed, succeeded) {
  const a = mainSegment(failed), b = mainSegment(succeeded);
  if (!a || !b || a === b) return false;
  const p = program(a);
  if (!p || IGNORE.has(p) || p !== program(b)) return false;
  const wa = taskWords(a);
  return [...taskWords(b)].some(w => wa.has(w));
}

// Where the lesson applies: the folder Claude ran it in, if not the project root; else the folder of the first
// project path in the command (two levels deep at most, e.g. apps/web); else the whole project.
export function lessonScope(projectDir, cwd, command, shell = 'bash') {
  const rel = cwd ? path.relative(projectDir, cwd).replace(/\\/g, '/') : '';
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return [`${rel.split('/').slice(0, 2).join('/')}/**`];
  // Arguments as the shell sees them: "apps/my web/x.mjs" is one argument, not "apps/my and web/x.mjs" (which
  // gave the over-broad apps/** before Step 08).
  for (const tok of words(mainSegment(command, shell), shell).slice(1)) {
    const t = tok.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!t || t.startsWith('-') || t.startsWith('/') || t.includes('..') || /^[A-Za-z]:/.test(t)) continue;
    const parts = t.split('/');
    if (parts.length < 2) continue;
    const dirs = parts.slice(0, -1).slice(0, 2);
    if (fs.existsSync(path.join(projectDir, ...dirs))) return [`${dirs.join('/')}/**`];
  }
  return ['**'];
}

const pendingFile = storeDir => path.join(storeDir, 'pending-failure.json');
// An entry an older version wrote may hold a value current redaction removes (0.8.0 kept bare opaque arguments). It
// is only a hint kept ten minutes, so such an entry is dropped rather than repaired.
const safeEntries = p => Object.fromEntries(Object.entries(p && typeof p === 'object' ? p : {})
  .filter(([, v]) => v && typeof v.command === 'string' && typeof v.ts === 'string' && redact(v.command) === v.command));
function loadPending(storeDir) {
  try { return safeEntries(JSON.parse(fs.readFileSync(pendingFile(storeDir), 'utf8'))); } catch { return {}; }
}
// Session start: rewrite the file without unsafe or expired entries (removed when none is left). Throws if the store
// cannot be written; the caller reports nothing and the entry stays on disk until a later write succeeds.
export function cleanPending(storeDir) {
  if (!fs.existsSync(pendingFile(storeDir))) return;
  withLock(storeDir, 'pending', () => savePending(storeDir, loadPending(storeDir)), { timeoutMs: 500 });
}
function savePending(storeDir, p) {
  const live = Object.fromEntries(Object.entries(p).filter(([, v]) => Date.now() - Date.parse(v.ts) < PENDING_MS));
  if (Object.keys(live).length) writeAtomic(pendingFile(storeDir), live);
  else fs.rmSync(pendingFile(storeDir), { force: true });
}

export function noteFailure(storeDir, session, command, shell = 'bash') {
  if (!command) return;
  withLock(storeDir, 'pending', () => {
    const p = loadPending(storeDir);
    p[session] = { ts: new Date().toISOString(), command: redact(mainSegment(command, shell)).slice(0, 300) };
    savePending(storeDir, p);
  });
}

// Called on every successful shell command. Returns the proposal (new or seen again) or null.
export function noteSuccess(storeDir, { session, command, projectDir, cwd, shell = 'bash' }) {
  return withLock(storeDir, 'pending', () => {
    const p = loadPending(storeDir);
    const f = p[session];
    if (!f || Date.now() - Date.parse(f.ts) >= PENDING_MS) { if (f) { delete p[session]; savePending(storeDir, p); } return null; }
    const ok = redact(mainSegment(command, shell)).slice(0, 300);
    if (!sameTask(f.command, ok)) return null;          // keep waiting: the next success may be the alternative
    delete p[session];
    savePending(storeDir, p);

    const evidence = { failed: f.command, succeeded: ok, firstSeen: f.ts, lastSeen: new Date().toISOString(), count: 1 };
    if (wasRejected(storeDir, evidence)) return null;   // the user said no to this lesson before
    const scope = { paths: lessonScope(projectDir, cwd, command, shell) };
    const where = scope.paths[0] === '**' ? 'In this project' : `In ${scope.paths[0].replace(/\/\*\*$/, '')}`;
    const r = addDecision(storeDir, {
      status: 'proposed',
      text: `${where}, run \`${ok}\` instead of \`${f.command}\``,
      reason: `\`${f.command}\` failed, then \`${ok}\` succeeded on the same task.`,
      source: { by: 'claude', via: 'inferred:failure-recovery', inferred: true },
      scope,
      evidence,
    });
    // Already active (confirmed earlier): nothing to propose.
    if (r.duplicate && r.decision.status === 'active') return null;
    if (r.duplicate && r.decision.evidence) {
      const e = r.decision.evidence;
      const d = revise(storeDir, r.decision.id, r.decision.revision, { evidence: { ...e, lastSeen: evidence.lastSeen, count: e.count + 1 } });
      return { decision: d, seenBefore: true };
    }
    return { decision: r.decision, seenBefore: r.duplicate };
  });
}

export const proposals = storeDir => listDecisions(storeDir, { statuses: ['proposed'] });
