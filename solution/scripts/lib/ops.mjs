// What a session can do with the store, with structured input (used by the MCP server, mcp.mjs).
//
// Every write made from inside a Claude session names the user's words that asked for it (`quote`), and the
// quote must match a prompt the user really sent (prompts.mjs). So a decision marked "by user" carries words the
// user typed, and Claude cannot confirm, reject, rescope or forget anything on its own initiative.
// The command line (nsit.mjs) is the person at their own terminal, so it needs no quote.
import { resolveStore } from './identity.mjs';
import {
  StoreError, ensureProject, addDecision, getDecision, listDecisions, reviseDecision, forgetDecision,
  confirmDecision, rejectDecision,
} from './store.mjs';
import { verifyQuote } from './prompts.mjs';
import { evaluate } from './expiry.mjs';
import { consentStatus } from './guard.mjs';

// Validity is never stored: it is worked out against this checkout each time a decision is retrieved.
const withValidity = (ident, d) => {
  const { fingerprint, ...v } = evaluate(d, ident.projectDir);
  return { ...d, validity: v };
};

export const store = project => resolveStore(project ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd());

function needQuote(storeDir, quote, opts) {
  if (typeof quote !== 'string' || !quote.trim()) {
    throw new StoreError('unverified', 'quote is required: copy the user\'s sentence that asked for this, exactly as they typed it');
  }
  const v = verifyQuote(storeDir, quote, opts);
  if (!v) {
    throw new StoreError('unverified', opts?.after
      ? 'quote does not match anything the user said since this was proposed. Ask the user, then quote their reply exactly.'
      : 'quote does not match a message the user sent. Copy one or more whole sentences from their message exactly; do not paraphrase.');
  }
  return v;
}

const asPaths = p => (Array.isArray(p) ? p : typeof p === 'string' ? p.split(',') : []).map(s => String(s).trim()).filter(Boolean);

// A decision the user stated: from /remember (origin "explicit") or from ordinary conversation ("conversation").
export function save(ident, { text, reason, quote, paths, operations, origin = 'conversation', expires } = {}) {
  const { storeDir, kind } = ident;
  const v = needQuote(storeDir, quote);
  ensureProject(storeDir, kind);
  const ps = asPaths(paths);
  const r = addDecision(storeDir, {
    text, reason, expires,
    source: { by: 'user', via: origin === 'explicit' ? 'skill:remember' : 'conversation', quote, verified: true, quoteKey: v.key },
    scope: ps.length || operations?.length ? { paths: ps.length ? ps : ['**'], operations } : undefined,
  });
  return { duplicate: r.duplicate, decision: r.decision };
}

export function rescope(ident, { id, paths, quote }) {
  const { storeDir } = ident;
  needQuote(storeDir, quote);
  const ps = asPaths(paths);
  if (!ps.length) throw new StoreError('invalid', 'paths is required, e.g. ["apps/web/**"]');
  const cur = getDecision(storeDir, id);
  return reviseDecision(storeDir, id, cur.revision, { scope: { paths: ps, operations: cur.scope.operations } });
}

// The user changes a decision they already have (its rule, reason or end condition) in conversation. Same id; the
// previous fields stay in its history. A user decision is now attributed to the words that changed it; an inferred
// lesson stays inferred. Any guard consent lapses, as with every revision.
export function revise(ident, { id, quote, text, reason, expires } = {}) {
  const { storeDir } = ident;
  const v = needQuote(storeDir, quote);
  const cur = getDecision(storeDir, id);
  if (cur.status !== 'active') throw new StoreError('invalid', `${id} is ${cur.status}; only an active decision can be revised`);
  const changes = {};
  if (typeof text === 'string' && text.trim()) changes.text = text;
  if (typeof reason === 'string' && reason.trim()) changes.reason = reason;
  if (expires !== undefined) changes.expires = expires;
  if (!Object.keys(changes).length) throw new StoreError('invalid', 'give at least one of text, reason or expires');
  if (!cur.source?.inferred) changes.source = { by: 'user', via: 'conversation', quote, verified: true, quoteKey: v.key };
  return reviseDecision(storeDir, id, cur.revision, changes);
}

export function confirm(ident, { id, quote }) {
  const { storeDir } = ident;
  const cur = getDecision(storeDir, id);
  needQuote(storeDir, quote, { after: cur.createdAt });
  return confirmDecision(storeDir, id, { by: 'user', quote });
}

export function reject(ident, { id, quote }) {
  const { storeDir } = ident;
  const cur = getDecision(storeDir, id);
  needQuote(storeDir, quote, { after: cur.createdAt });
  return rejectDecision(storeDir, id);
}

export function forget(ident, { id, quote }) {
  const { storeDir } = ident;
  needQuote(storeDir, quote);
  return forgetDecision(storeDir, id);
}

export function list(ident, { status = 'active' } = {}) {
  const statuses = status === 'all' ? ['active', 'proposed', 'retired'] : [status];
  return listDecisions(ident.storeDir, { statuses }).map(d => withValidity(ident, d));
}

export const show = (ident, { id }) => withValidity(ident, getDecision(ident.storeDir, id));

// Where a decision came from and, for an inferred lesson, whether the user has agreed to it. Both are kept: a
// confirmed lesson is still inferred (Claude drew it from what happened), and it is no longer a pending proposal.
// Used by recall (what a fresh session is told) and by why/review, so the two never disagree.
const HOW = { 'inferred:failure-recovery': 'inferred by Claude from a failed run and a successful retry' };
export function origin(d, { quote = false } = {}) {
  const s = d.source ?? {};
  if (!s.inferred) return `stated by ${s.by === 'user' ? 'the user' : s.by} via ${s.via}`;
  const how = HOW[s.via] ?? `inferred by Claude (${s.via})`;
  if (!s.confirmedBy) return `${how}; NOT confirmed by the user`;
  const who = s.confirmedBy === 'user' ? 'the user' : s.confirmedBy;
  return `${how}; confirmed by ${who} on ${String(s.confirmedAt).slice(0, 10)}` + (quote && s.confirmQuote ? ` ("${s.confirmQuote}")` : '');
}

// Lessons saved before 0.8.0 begin their reason with "Inferred from this session:", which is wrong when read in a
// later session; origin() says how it was inferred instead.
export const reasonText = d => (d.source?.inferred ? String(d.reason).replace(/^Inferred from this session:\s*/, '') : d.reason);

// Plain language: what it says, where it applies, whether it is advisory or a guard, and who it came from.
export function describe(d, projectDir) {
  const s = d.source ?? {};
  const c = consentStatus(d), e = d.enforcement ?? {};
  const mode = c.effective
    ? `GUARD: blocks "${e.command}" in ${e.scope.join(', ')} (${c.reason})${e.alternative ? `; allowed instead: "${e.alternative}"` : ''}`
    : e.command
      ? `advisory; guard consent for "${e.command}" is NOT in effect: ${c.reason}. Only the user can approve again (nsit.mjs guard add ... --yes)`
      : 'advisory (Claude is told; nothing is blocked)';
  const from = origin(d, { quote: true }) +
    (!s.inferred && s.quote ? `, in their words: "${s.quote}"${s.verified ? ' (matches a message they sent)' : ''}` : '');
  const ev = d.evidence ? `\n  evidence: \`${d.evidence.failed}\` failed, then \`${d.evidence.succeeded}\` succeeded (seen ${d.evidence.count}x, last ${d.evidence.lastSeen.slice(0, 10)})` : '';
  const ops = d.scope.operations?.length ? ` (${d.scope.operations.join(', ')})` : '';
  let valid = '';
  if (projectDir) {
    const v = evaluate(d, projectDir);
    const label = { unconditional: 'yes, unconditional', valid: 'yes', expired: 'no, ended', unknown: 'withheld and any guard suspended (unknown)' }[v.state];
    valid = `\n  in force in this checkout: ${label}: ${v.detail}`;
  }
  return `${d.id} [${d.status}, rev ${d.revision}] ${d.text}\n  why: ${reasonText(d)}\n  applies to: ${d.scope.paths.join(', ')}${ops}${valid}\n  mode: ${mode}\n  from: ${from}, ${d.createdAt.slice(0, 10)}${ev}`;
}

export function why(ident, { id } = {}) {
  if (id) {
    const d = getDecision(ident.storeDir, id);
    const hist = d.history.length ? `\n  earlier revisions: ${d.history.map(h => `rev ${h.revision} (${h.status}, ${(h.scope?.paths ?? []).join(', ')}, ${String(h.updatedAt).slice(0, 10)})`).join('; ')}` : '';
    return describe(d, ident.projectDir) + hist;
  }
  const active = listDecisions(ident.storeDir);
  const proposed = listDecisions(ident.storeDir, { statuses: ['proposed'] });
  if (!active.length && !proposed.length) return 'No remembered decisions or guards in this project.';
  return [
    ...active.map(d => describe(d, ident.projectDir)),
    ...(proposed.length ? ['Proposed lessons (not active until the user confirms):', ...proposed.map(describe)] : []),
  ].join('\n');
}
