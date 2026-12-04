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

export function writeAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, 'wx');
  try { fs.writeSync(fd, JSON.stringify(value, null, 2) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  // Test-only crash point, used by tests/store.test.mjs to prove an interrupted write leaves the old file intact.
  if (process.env.NSIT_TEST_CRASH === 'before-rename') process.exit(9);
  retry(() => fs.renameSync(tmp, file));
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function withLock(storeDir, name, fn, { timeoutMs = 3000, staleMs = 10000 } = {}) {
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

export function listDecisions(storeDir, { includeRetired = false } = {}) {
  let names = [];
  try { names = fs.readdirSync(decisionsDir(storeDir)); } catch { return []; }
  return names
    .filter(n => /^d_[a-z2-7]{10}\.json$/.test(n))          // temp files and tombstones are never read
    .map(n => readDecision(path.join(decisionsDir(storeDir), n)))
    .filter(d => d && (includeRetired || d.status === 'active'))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function cleanText(v, field, { required = true, max = 500 } = {}) {
  if (v == null || v === '') { if (required) throw new StoreError('invalid', `${field} is required`); return ''; }
  const s = redact(String(v)).replace(/\s+/g, ' ').trim();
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

function cleanScope(s) {
  const paths = (s?.paths ?? ['**']).map(p => cleanText(p, 'scope.paths', { max: 200 }).replace(/\\/g, '/'));
  return { paths: paths.length ? paths : ['**'] };
}

function cleanEnforcement(e) {
  if (!e || !e.consent) return { consent: false };
  return {
    consent: true,
    command: cleanText(e.command, 'enforcement.command', { max: 300 }),
    grantedBy: cleanText(e.grantedBy ?? 'user', 'enforcement.grantedBy', { max: 100 }),
    grantedAt: e.grantedAt ?? now(),
  };
}

const normKey = d => `${d.text.toLowerCase()}\u0000${d.scope.paths.join(',')}`;

export function addDecision(storeDir, input) {
  const text = cleanText(input.text, 'text');
  const draft = {
    text,
    reason: cleanText(input.reason, 'reason'),
    source: {
      by: cleanText(input.source?.by ?? 'user', 'source.by', { max: 100 }),
      via: cleanText(input.source?.via ?? 'cli', 'source.via', { max: 100 }),
    },
    scope: cleanScope(input.scope),
    expires: validateExpiry(input.expires),
    enforcement: cleanEnforcement(input.enforcement),
  };
  return withLock(storeDir, 'add', () => {
    // A second write of the same rule for the same scope returns the existing decision instead of a copy.
    const dup = listDecisions(storeDir).find(d => normKey(d) === normKey(draft));
    if (dup) return { decision: dup, duplicate: true };
    let id;
    do { id = newId(); } while (fs.existsSync(fileOf(storeDir, id)) || fs.existsSync(tombOf(storeDir, id)));
    const t = now();
    const d = { schema: 1, id, revision: 1, status: 'active', ...draft, createdAt: t, updatedAt: t, history: [] };
    writeAtomic(fileOf(storeDir, id), d);
    return { decision: d, duplicate: false };
  });
}

const SNAPSHOT_FIELDS = ['revision', 'status', 'text', 'reason', 'source', 'scope', 'expires', 'enforcement', 'updatedAt'];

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
    if ('status' in changes) {
      if (!['active', 'retired'].includes(changes.status)) throw new StoreError('invalid', 'status must be active or retired');
      next.status = changes.status;
    }
    if (changes.source) next.source = { by: cleanText(changes.source.by ?? 'user', 'source.by'), via: cleanText(changes.source.via ?? 'cli', 'source.via') };
    next.history = [...cur.history, Object.fromEntries(SNAPSHOT_FIELDS.map(k => [k, cur[k]]))];
    next.revision = cur.revision + 1;
    next.updatedAt = now();
    writeAtomic(fileOf(storeDir, id), next);
    return next;
  });
}

export function forgetDecision(storeDir, id) {
  return withLock(storeDir, id, () => {
    getDecision(storeDir, id); // throws if missing or already forgotten
    const dir = decisionsDir(storeDir);
    // The decision file holds every revision, so removing it removes the whole history. Stray temp files from
    // an interrupted write could still hold the text: remove those too.
    for (const n of fs.readdirSync(dir)) if (n === `${id}.json` || n.startsWith(`${id}.json.`)) retry(() => fs.rmSync(path.join(dir, n), { force: true }));
    writeAtomic(tombOf(storeDir, id), { id, forgottenAt: now() });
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
