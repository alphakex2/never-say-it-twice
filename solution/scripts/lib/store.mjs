// Decision store: one JSON file per decision, holding its current revision and its earlier revisions.
//
//   <storeDir>/project.json              { schema, projectId, kind, createdAt }  (no paths, no payload)
//   <storeDir>/decisions/<id>.json       the decision (current fields + history of earlier revisions)
//   <storeDir>/decisions/<id>.forgotten  tombstone after forget: id and time only, no payload
//   <storeDir>/locks/<name>.lock         short-lived write locks
//
// Writes go to a temp file that is then renamed over the target, so a crash leaves either the old or the new
// file, never half of one. Each write holds a lock, and revisions use compare-and-swap (expectRevision), so two
// sessions cannot silently overwrite each other. Forget deletes the file itself: no log or index keeps the text.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { redact } from './redact.mjs';

export class StoreError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const ID_RE = /^d_[a-z2-7]{10}$/;
const EXPIRY_KINDS = new Set(['date', 'json-number']);
const NUM_OPS = new Set(['>=', '>', '==', '<', '<=']);

const now = () => new Date().toISOString();
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function newId() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  return 'd_' + Array.from(crypto.randomBytes(10), b => alphabet[b & 31]).join('');
}

function retry(fn) {
  // Windows can briefly refuse a rename while a scanner or reader holds the file.
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) {
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      sleep(15 * (i + 1));
    }
  }
}

export function writeAtomic(file, value, raw) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, 'wx');
  try { fs.writeSync(fd, raw ?? JSON.stringify(value, null, 2) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  // Test-only crash point, used by tests/store.test.mjs to prove an interrupted write leaves the old file intact.
  if (process.env.NSIT_TEST_CRASH === 'before-rename') process.exit(9);
  retry(() => fs.renameSync(tmp, file));
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

export function withLock(storeDir, name, fn, { timeoutMs = 3000, staleMs = 10000 } = {}) {
  const lock = path.join(storeDir, 'locks', `${name}.lock`);
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const fd = fs.openSync(lock, 'wx');
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // A lock whose owner died (crash, kill) or that is older than staleMs is taken over.
      try {
        const owner = Number(fs.readFileSync(lock, 'utf8'));
        if ((owner && !alive(owner)) || Date.now() - fs.statSync(lock).mtimeMs > staleMs) { fs.rmSync(lock, { force: true }); continue; }
      } catch { continue; }
      if (Date.now() > deadline) throw new StoreError('locked', `store is busy (${name}); try again`);
      sleep(20);
    }
  }
  try { return fn(); } finally { fs.rmSync(lock, { force: true }); }
}

const decisionsDir = storeDir => path.join(storeDir, 'decisions');
const fileOf = (storeDir, id) => path.join(decisionsDir(storeDir), `${id}.json`);
const tombOf = (storeDir, id) => path.join(decisionsDir(storeDir), `${id}.forgotten`);

export function ensureProject(storeDir, kind) {
  const f = path.join(storeDir, 'project.json');
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* create below */ }
  return withLock(storeDir, 'project', () => {
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* still missing */ }
    const p = { schema: 1, projectId: crypto.randomUUID(), kind, createdAt: now() };
    writeAtomic(f, p);
    return p;
  });
}

function readDecision(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

export function getDecision(storeDir, id) {
  if (!ID_RE.test(id)) throw new StoreError('bad-id', `not a decision id: ${id}`);
  if (fs.existsSync(tombOf(storeDir, id))) throw new StoreError('forgotten', `${id} was forgotten`);
  const d = readDecision(fileOf(storeDir, id));
  if (!d) throw new StoreError('not-found', `no decision ${id} in this project`);
  return d;
}

// Default: active decisions only. Proposed lessons are never active until the user confirms them.
export function listDecisions(storeDir, { includeRetired = false, statuses } = {}) {
  const want = new Set(statuses ?? (includeRetired ? ['active', 'retired'] : ['active']));
  let names = [];
  try { names = fs.readdirSync(decisionsDir(storeDir)); } catch { return []; }
  return names
    .filter(n => /^d_[a-z2-7]{10}\.json$/.test(n))          // temp files and tombstones are never read
    .map(n => readDecision(path.join(decisionsDir(storeDir), n)))
    .filter(d => d && want.has(d.status))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function cleanText(v, field, { required = true, max = 500 } = {}) {
  if (v == null || v === '') { if (required) throw new StoreError('invalid', `${field} is required`); return ''; }
  // The user's wording is kept as typed (spaces, quotes, apostrophes); only line breaks and tabs become spaces.
  const s = redact(String(v)).replace(/[\r\n\t\v\f]+/g, ' ').trim();
  if (s.length > max) throw new StoreError('invalid', `${field} is longer than ${max} characters`);
  return s;
}

export function validateExpiry(e) {
  if (e == null) return null;
  if (typeof e !== 'object' || !EXPIRY_KINDS.has(e.kind)) {
    throw new StoreError('invalid', `expires.kind must be one of: ${[...EXPIRY_KINDS].join(', ')}`);
  }
  if (e.kind === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.on ?? '') || Number.isNaN(Date.parse(e.on))) throw new StoreError('invalid', 'expires.on must be YYYY-MM-DD');
    return { kind: 'date', on: e.on };
  }
  // json-number: the rule ends once the number at `pointer` in `file` satisfies `op value`.
  // e.g. { kind: 'json-number', file: 'package.json', pointer: '/version_major', op: '>=', value: 3 }
  if (typeof e.file !== 'string' || !e.file || path.isAbsolute(e.file) || e.file.split(/[\\/]/).includes('..')) {
    throw new StoreError('invalid', 'expires.file must be a project-relative path');
  }
  if (typeof e.pointer !== 'string' || !e.pointer.startsWith('/')) throw new StoreError('invalid', 'expires.pointer must be a JSON pointer like /a/b');
  if (!NUM_OPS.has(e.op)) throw new StoreError('invalid', `expires.op must be one of ${[...NUM_OPS].join(' ')}`);
  if (typeof e.value !== 'number' || !Number.isFinite(e.value)) throw new StoreError('invalid', 'expires.value must be a number');
  return { kind: 'json-number', file: e.file.replace(/\\/g, '/'), pointer: e.pointer, op: e.op, value: e.value };
}

const OPERATIONS = new Set(['test', 'build', 'lint', 'deploy', 'start']);

// Where (project-relative globs) and, optionally, for which operations (test, build, ...) a decision applies.
function cleanScope(s) {
  const paths = (s?.paths ?? ['**']).map(p => cleanText(p, 'scope.paths', { max: 200 }).replace(/\\/g, '/'));
  const out = { paths: paths.length ? paths : ['**'] };
  if (Array.isArray(s?.operations) && s.operations.length) {
    const bad = s.operations.filter(o => !OPERATIONS.has(o));
    if (bad.length) throw new StoreError('invalid', `scope.operations must be among: ${[...OPERATIONS].join(', ')}`);
    out.operations = [...new Set(s.operations)];
  }
  return out;
}

// Advisory (the default) means Claude is told the rule; guard means a matching command is blocked. Only a guard
// needs consent, and nothing but `guard add --yes` sets it: inferred lessons and repeated failures never do.
function cleanEnforcement(e) {
  if (!e || !e.consent) {
    const out = { consent: false, mode: 'advisory' };
    if (e?.command) out.command = cleanText(e.command, 'enforcement.command', { max: 300 });
    if (e?.alternative) out.alternative = cleanText(e.alternative, 'enforcement.alternative', { max: 300 });
    if (e?.revoked) out.revoked = { at: e.revoked.at ?? now(), by: cleanText(e.revoked.by ?? 'user', 'revoked.by', { max: 100 }) };
    if (e?.lapsed) out.lapsed = { atRevision: e.lapsed.atRevision, wasRevision: e.lapsed.wasRevision, reason: cleanText(e.lapsed.reason, 'lapsed.reason', { max: 300 }) };
    return out;
  }
  return {
    consent: true,
    mode: 'guard',
    command: cleanText(e.command, 'enforcement.command', { max: 300 }),
    ...(e.alternative ? { alternative: cleanText(e.alternative, 'enforcement.alternative', { max: 300 }) } : {}),
    // Bound below (addDecision / reviseDecision) to the revision and scope it is written with.
    ...(Number.isInteger(e.boundRevision) ? { boundRevision: e.boundRevision } : {}),
    ...(Array.isArray(e.scope) ? { scope: e.scope.map(String) } : {}),
    grantedBy: cleanText(e.grantedBy ?? 'user', 'enforcement.grantedBy', { max: 100 }),
    grantedAt: e.grantedAt ?? now(),
  };
}

function cleanSource(s) {
  const out = {
    by: cleanText(s?.by ?? 'user', 'source.by', { max: 100 }),
    via: cleanText(s?.via ?? 'cli', 'source.via', { max: 100 }),
  };
  if (s?.quote) out.quote = cleanText(s.quote, 'source.quote', { max: 1000 });
  if (s?.verified) out.verified = true;                       // the quote matched a prompt the user sent
  if (s?.quoteKey) out.quoteKey = String(s.quoteKey).replace(/[^a-f0-9]/g, '').slice(0, 32);
  if (s?.inferred) out.inferred = true;                       // Claude drew it from what happened, not the user
  for (const k of ['confirmedBy', 'confirmedAt', 'confirmQuote']) if (s?.[k]) out[k] = cleanText(s[k], `source.${k}`, { max: 1000 });
  return out;
}

// Minimal evidence for an inferred lesson: the two commands (secrets redacted), when, and how often. No output.
function cleanEvidence(e) {
  if (!e) return undefined;
  return {
    failed: cleanText(e.failed, 'evidence.failed', { max: 300 }),
    succeeded: cleanText(e.succeeded, 'evidence.succeeded', { max: 300 }),
    firstSeen: e.firstSeen ?? now(),
    lastSeen: e.lastSeen ?? e.firstSeen ?? now(),
    count: Number.isInteger(e.count) && e.count > 0 ? e.count : 1,
  };
}

const NEGATIONS = new Set(['not', 'never', "don't", 'dont', 'no', 'avoid', 'stop', 'without', 'instead']);
const STOP = new Set(['the', 'a', 'an', 'for', 'to', 'of', 'in', 'on', 'and', 'or', 'we', 'you', 'please', 'should', 'use', 'is', 'are', 'it', 'this', 'that', 'with', 'from', 'always']);
const words = t => t.toLowerCase().replace(/[\u2019`]/g, "'").split(/[^a-z0-9'_:.-]+/).filter(Boolean);
const contentWords = t => new Set(words(t).filter(w => !STOP.has(w) && !NEGATIONS.has(w)));
const negations = t => words(t).filter(w => NEGATIONS.has(w)).sort().join(' ');

const normKey = d => `${d.text.toLowerCase().replace(/\s+/g, ' ').trim()}\u0000${d.scope.paths.join(',')}`;
const sameScope = (a, b) => a.scope.paths.join(',') === b.scope.paths.join(',');

// Is `draft` the same rule as an existing decision? Same wording; or the same words the user typed (verified
// quote) for the same scope; or, for the same scope, nearly the same content words with the same negations
// ("use X" and "don't use X" are never merged). For inferred lessons: the same failed/succeeded pair.
export function sameRule(a, b) {
  if (normKey(a) === normKey(b)) return true;
  if (a.evidence && b.evidence) return a.evidence.failed === b.evidence.failed && a.evidence.succeeded === b.evidence.succeeded;
  if (!sameScope(a, b)) return false;
  if (a.source?.quoteKey && a.source.quoteKey === b.source?.quoteKey) return true;
  if (negations(a.text) !== negations(b.text)) return false;
  const x = contentWords(a.text), y = contentWords(b.text);
  const inter = [...x].filter(w => y.has(w)).length;
  const union = new Set([...x, ...y]).size;
  return union > 0 && inter / union >= 0.8;
}

export function addDecision(storeDir, input) {
  const text = cleanText(input.text, 'text');
  const draft = {
    text,
    reason: cleanText(input.reason, 'reason'),
    source: cleanSource(input.source),
    scope: cleanScope(input.scope),
    expires: validateExpiry(input.expires),
    enforcement: cleanEnforcement(input.enforcement),
    ...(input.evidence ? { evidence: cleanEvidence(input.evidence) } : {}),
  };
  const status = input.status === 'proposed' ? 'proposed' : 'active';
  if (status === 'proposed' && draft.enforcement.consent) throw new StoreError('consent', 'a proposed lesson cannot enforce anything');
  return withLock(storeDir, 'add', () => {
    // A second write of the same rule for the same scope returns the existing decision instead of a copy.
    // A proposal is checked against active decisions and other proposals; a user's own rule only against active
    // decisions, so stating a rule yourself is never swallowed by an unconfirmed proposal.
    const dup = listDecisions(storeDir, { statuses: status === 'proposed' ? ['active', 'proposed'] : ['active'] }).find(d => sameRule(d, draft));
    if (dup) return { decision: dup, duplicate: true };
    let id;
    do { id = newId(); } while (fs.existsSync(fileOf(storeDir, id)) || fs.existsSync(tombOf(storeDir, id)));
    const t = now();
    const d = { schema: 1, id, revision: 1, status, ...draft, createdAt: t, updatedAt: t, history: [] };
    if (d.enforcement.consent) d.enforcement = { ...d.enforcement, boundRevision: 1, scope: [...d.scope.paths] };
    writeAtomic(fileOf(storeDir, id), d);
    return { decision: d, duplicate: false };
  });
}

const SNAPSHOT_FIELDS = ['revision', 'status', 'text', 'reason', 'source', 'scope', 'expires', 'enforcement', 'evidence', 'updatedAt'];

export function reviseDecision(storeDir, id, expectRevision, changes) {
  return withLock(storeDir, id, () => {
    const cur = getDecision(storeDir, id);
    if (cur.revision !== expectRevision) {
      throw new StoreError('conflict', `${id} is at revision ${cur.revision}, not ${expectRevision}; reread and retry`);
    }
    const next = { ...cur };
    if ('text' in changes) next.text = cleanText(changes.text, 'text');
    if ('reason' in changes) next.reason = cleanText(changes.reason, 'reason');
    if ('scope' in changes) next.scope = cleanScope(changes.scope);
    if ('expires' in changes) next.expires = validateExpiry(changes.expires);
    if ('enforcement' in changes) next.enforcement = cleanEnforcement(changes.enforcement);
    if ('evidence' in changes) next.evidence = cleanEvidence(changes.evidence);
    if ('status' in changes) {
      if (!['active', 'retired', 'proposed'].includes(changes.status)) throw new StoreError('invalid', 'status must be active, retired or proposed');
      next.status = changes.status;
    }
    if (changes.source) next.source = cleanSource({ ...cur.source, ...changes.source });
    if (next.status === 'proposed' && next.enforcement.consent) throw new StoreError('consent', 'a proposed lesson cannot enforce anything');
    next.history = [...cur.history, Object.fromEntries(SNAPSHOT_FIELDS.filter(k => k in cur).map(k => [k, cur[k]]))];
    next.revision = cur.revision + 1;
    // Guard consent is for one revision. Fresh consent in this change is bound to the new revision and scope; any
    // other change to a guarded decision lets the consent lapse (it stays visible, and the user can approve again).
    if ('enforcement' in changes && next.enforcement.consent) {
      next.enforcement = { ...next.enforcement, boundRevision: next.revision, scope: [...next.scope.paths] };
    } else if (!('enforcement' in changes) && cur.enforcement?.consent) {
      const what = Object.keys(changes).join(', ') || 'revision';
      next.enforcement = cleanEnforcement({
        consent: false, command: cur.enforcement.command, alternative: cur.enforcement.alternative,
        lapsed: { atRevision: next.revision, wasRevision: cur.enforcement.boundRevision ?? null, reason: `the decision changed (${what}) at revision ${next.revision}; consent was for revision ${cur.enforcement.boundRevision ?? '?'}` },
      });
    }
    next.updatedAt = now();
    writeAtomic(fileOf(storeDir, id), next);
    return next;
  });
}

export function forgetDecision(storeDir, id) {
  return withLock(storeDir, id, () => {
    const cur = getDecision(storeDir, id); // throws if missing or already forgotten
    const dir = decisionsDir(storeDir);
    // The decision file holds every revision, so removing it removes the whole history. Stray temp files from
    // an interrupted write could still hold the text: remove those too.
    for (const n of fs.readdirSync(dir)) if (n === `${id}.json` || n.startsWith(`${id}.json.`)) retry(() => fs.rmSync(path.join(dir, n), { force: true }));
    writeAtomic(tombOf(storeDir, id), { id, forgottenAt: now() });
    scrubEvents(storeDir, id);
    scrubSessions(storeDir, id);
    // Every revision's quote hash: a decision revised in conversation carries one per revising message.
    for (const k of new Set([cur.source?.quoteKey, ...cur.history.map(h => h.source?.quoteKey)].filter(Boolean))) scrubPromptHash(storeDir, k);
    return { id, forgotten: true };
  });
}

// Remove temp files left by interrupted writes (older than a minute, so live writers are never disturbed).
export function sweepTemp(storeDir) {
  let n = 0;
  try {
    for (const name of fs.readdirSync(decisionsDir(storeDir))) {
      const f = path.join(decisionsDir(storeDir), name);
      if (name.endsWith('.tmp') && Date.now() - fs.statSync(f).mtimeMs > 60_000) { fs.rmSync(f, { force: true }); n++; }
    }
  } catch { /* no store yet */ }
  return n;
}

// Drop every diagnostics line that names this decision, so nothing the plugin can read still points at it.
function scrubEvents(storeDir, id) {
  const f = path.join(storeDir, 'events.jsonl');
  let lines;
  try { lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return; }
  const kept = lines.filter(l => !l.includes(`"${id}"`));
  if (kept.length !== lines.length) writeAtomic(f, null, kept.length ? kept.join('\n') + '\n' : '');
}

// Drop the salted hash of the quoted sentence from prompts.json (see prompts.mjs), so nothing that fingerprints the
// user's words for this decision stays behind.
function scrubPromptHash(storeDir, key) {
  const f = path.join(storeDir, 'prompts.json');
  let p;
  try { p = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return; }
  if (!Array.isArray(p.entries)) return;
  for (const e of p.entries) e.hashes = (e.hashes ?? []).filter(h => h !== key);
  writeAtomic(f, p);
}

// Drop the id from every session's "already told" list (sessions.json, see recall.mjs).
function scrubSessions(storeDir, id) {
  const f = path.join(storeDir, 'sessions.json');
  let all;
  try { all = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return; }
  let changed = false;
  for (const v of Object.values(all)) if (v?.seen && id in v.seen) { delete v.seen[id]; changed = true; }
  if (changed) writeAtomic(f, all);
}

// A proposed lesson becomes active only when the user confirms it; it stays advisory.
export function confirmDecision(storeDir, id, { by = 'user', quote } = {}) {
  const cur = getDecision(storeDir, id);
  if (cur.status !== 'proposed') throw new StoreError('invalid', `${id} is ${cur.status}, not a proposal`);
  return reviseDecision(storeDir, id, cur.revision, {
    status: 'active',
    enforcement: { consent: false },
    source: { confirmedBy: by, confirmedAt: now(), ...(quote ? { confirmQuote: quote } : {}) },
  });
}

// Rejecting a proposal forgets it entirely and remembers only a hash of the command pair, so the same lesson is
// not proposed again.
const pairKey = e => crypto.createHash('sha256').update(`${e.failed}\u0000${e.succeeded}`).digest('hex').slice(0, 32);

export function rejectDecision(storeDir, id) {
  const cur = getDecision(storeDir, id);
  if (cur.status !== 'proposed') throw new StoreError('invalid', `${id} is ${cur.status}, not a proposal; use forget`);
  if (cur.evidence) {
    withLock(storeDir, 'rejected', () => {
      const f = path.join(storeDir, 'rejected.json');
      let keys = [];
      try { keys = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* none yet */ }
      writeAtomic(f, [...new Set([...keys, pairKey(cur.evidence)])].slice(-500));
    });
  }
  forgetDecision(storeDir, id);
  return { id, rejected: true };
}

export function wasRejected(storeDir, evidence) {
  try { return JSON.parse(fs.readFileSync(path.join(storeDir, 'rejected.json'), 'utf8')).includes(pairKey(evidence)); } catch { return false; }
}
