#!/usr/bin/env node
// Never Say It Twice: single entry point for hooks and the command line.
//
// Hooks (called by hooks/hooks.json, hook JSON on stdin):
//   node nsit.mjs hook <EventName>
// Command line (prints JSON unless noted; --project DIR defaults to $CLAUDE_PROJECT_DIR, then the current folder):
//   remember --text T --reason R [--by WHO] [--via HOW] [--paths "a/**,b/**"] [--expires JSON]
//   remember --stdin                      same fields as one JSON object on stdin
//   show <id> | list [--all]
//   revise <id> --expect-revision N [--text T] [--reason R] [--paths P] [--expires JSON|null] [--status retired]
//   forget <id>
//   guard add --command C [--paths P] [--alternative A] [--expires JSON] [--reason R] [--id ID] --yes
//                                         consent bound to this command, scope and the revision it creates
//   guard list                            every guard: consent in effect or why not, validity, enforcing now
//   guard revoke <id> | guard clear       revoke one guard / all guards (the decisions stay, advisory)
//   why [id]                                              plain text: rule, reason, scope, advisory/guard, attribution
//   list --proposed | confirm <id> | reject <id>          inferred lessons: review, activate (advisory), discard
//   where                                                 which store this folder uses (kind, project id)
//   doctor                                                hooks seen, store readable/writable, damaged records,
//                                                         unknown expiry, revoked/lapsed guards; a fix for each
//
// Exit codes: 0 ok, 2 usage/invalid, 3 consent missing, 4 revision conflict, 5 not found/forgotten, 6 store busy.
// Hooks never fail closed: any internal error lets the tool call proceed.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveStore } from './lib/identity.mjs';
import {
  StoreError, ensureProject, addDecision, getDecision, listDecisions, reviseDecision, forgetDecision, sweepTemp,
  confirmDecision, rejectDecision,
} from './lib/store.mjs';
import { recordPrompt } from './lib/prompts.mjs';
import { noteFailure, noteSuccess, cleanPending } from './lib/lessons.mjs';
import { describe, why as whyText } from './lib/ops.mjs';
import { evaluate, inForce } from './lib/expiry.mjs';
import { guardVerdict, consentStatus, realish } from './lib/guard.mjs';
import { doctor } from './lib/doctor.mjs';
import { findPackages, packagesInPrompt, packagesInCommand, operationsOf, applicable, recallContext } from './lib/recall.mjs';

// ---------- conversational capture ----------

// A cheap first pass over the user's message: does it look like a lasting correction or convention? If so,
// Claude is reminded that it can save it. Claude still judges: a one-off request or a quotation is not saved.
const DIRECTIVE = /\b(use|don'?t|do not|never|always|prefer|avoid|instead|stop|must|should)\b/i;
const LASTING = /\b(because|since|so that|from now on|going forward|in this (repo|project)|every time|whenever)\b/i;
export const looksLikeRule = prompt => typeof prompt === 'string' && prompt.length < 2000 && DIRECTIVE.test(prompt) && LASTING.test(prompt);

function promptContext(storeDir, prompt, pending) {
  const notes = [];
  if (looksLikeRule(prompt)) {
    notes.push('Never Say It Twice: if this message sets a lasting rule for this project (a correction or convention ' +
      'with a reason), save it with the never-say-it-twice:learn skill. Do not save one-off requests for this task only, ' +
      'or words the user is quoting, reporting or asking about.');
  }
  if (pending.length) {
    notes.push('Never Say It Twice: proposed lesson(s) awaiting the user\'s answer (inferred, NOT active):\n' +
      pending.map(describe).join('\n') +
      '\nIf this message answers one, use the never-say-it-twice:review skill to confirm or reject it with the user\'s exact words. ' +
      'Never confirm a lesson the user has not agreed to.');
  }
  return notes.join('\n\n');
}

// ---------- guards ----------

// Claude Code runs shell commands through Bash, or through PowerShell on Windows. Both are checked (lib/guard.mjs).
export const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

function denyText(v, validity) {
  const d = v.decision, e = d.enforcement;
  const ran = v.invocation.kind === 'node' ? `node ${v.invocation.script}${v.invocation.args.length ? ' ' + v.invocation.args.join(' ') : ''}` : v.invocation.argv.join(' ');
  return `Never Say It Twice guard ${d.id} (revision ${d.revision}) blocks this: \`${v.invocation.segment}\` runs \`${ran}\`` +
    (v.invocation.via ? ` (via ${v.invocation.via})` : '') +
    `, the command the user approved a guard for in ${e.scope.join(', ')} ("${e.command}", approved by ${e.grantedBy} on ${String(e.grantedAt).slice(0, 10)}). ` +
    `Why: ${d.reason}. Rule: ${d.text}. Still in force here: ${validity.detail}. ` +
    (e.alternative ? `Use instead: \`${e.alternative}\`. ` : 'No alternative was named; ask the user. ') +
    `Do not retry this command or work around it; only the user can lift the guard (nsit.mjs guard revoke ${d.id}).`;
}

// ---------- diagnostics ----------

// Only what diagnostics need: when, which event, which tool, what we decided, and the decision id if one applied.
// Never prompt text, command text (not even its first word, which can be a private path), output or file paths.
const EVENTS_MAX_BYTES = 256 * 1024;

// Allowed extra fields: decision (pass/deny), id, outcome, proposal, validity, action, reconsidered.
function observe(storeDir, event, input, extra = {}) {
  try {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      event,
      session: String(input.session_id ?? '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 8),
      ...(input.tool_name ? { tool: String(input.tool_name).slice(0, 64) } : {}),
      ...(['startup', 'resume', 'clear', 'compact'].includes(input.source) ? { source: input.source } : {}),
      ...extra,
    });
    const f = path.join(storeDir, 'events.jsonl');
    fs.mkdirSync(storeDir, { recursive: true });
    fs.appendFileSync(f, line + '\n');
    if (fs.statSync(f).size > EVENTS_MAX_BYTES) {           // keep the newest half
      const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
      fs.writeFileSync(f, lines.slice(-Math.floor(lines.length / 2)).join('\n') + '\n');
    }
  } catch { /* diagnostics are best effort */ }
}

// ---------- hooks ----------

function emit(obj) { process.stdout.write(JSON.stringify(obj)); }

async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

function hookStore(input) {
  const ident = resolveStore(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  return ident;
}

async function runHook(event) {
  let input = {};
  try { input = JSON.parse((await readStdin()) || '{}'); } catch { /* malformed input: treat as empty */ }
  const { storeDir, kind } = hookStore(input);

  const projectDir = hookStore(input).projectDir;
  // projectDir is a real path; Claude's cwd may be the same folder through a symlink.
  if (input.cwd) input.cwd = realish(input.cwd);
  const session = String(input.session_id ?? '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 8);

  if (event === 'PreToolUse') {
    // Only shell commands can be guarded or reach a package; any other tool call reads no decision at all.
    if (!SHELL_TOOLS.has(input.tool_name)) { observe(storeDir, event, input, { decision: 'pass' }); return; }
    const all = listDecisions(storeDir);
    const cwdRel0 = input.cwd ? path.relative(projectDir, input.cwd).replace(/\\/g, '/') : '';
    const cwdRel = cwdRel0.startsWith('..') || path.isAbsolute(cwdRel0) ? '' : cwdRel0;
    let verdict = null;
    if (SHELL_TOOLS.has(input.tool_name)) {
      // Guards: consent must be in effect for this exact revision and scope, and the end condition is evaluated
      // against this checkout right now. Nothing from an earlier call or an earlier injection is reused.
      const live = [], off = [];
      for (const d of all) {
        if (!d.enforcement?.consent && !d.enforcement?.command) continue;
        const c = consentStatus(d);
        const v = c.effective ? evaluate(d, projectDir) : null;
        if (c.effective && inForce(v)) live.push({ d, v });
        else if (d.enforcement?.command) off.push({ d, v, c });
      }
      const args = { tool: input.tool_name, command: input.tool_input?.command, cwdRel, projectDir };
      verdict = guardVerdict(live.map(x => x.d), args);
      if (verdict) {
        const v = live.find(x => x.d.id === verdict.decision.id).v;
        observe(storeDir, event, input, { decision: verdict.verdict, id: verdict.decision.id, validity: v.state });
        emit({
          hookSpecificOutput: verdict.verdict === 'deny'
            ? { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: denyText(verdict, v) }
            : {
              hookEventName: 'PreToolUse', permissionDecision: 'ask',
              permissionDecisionReason: `Never Say It Twice cannot tell whether this runs \`${verdict.decision.enforcement.command}\`, ` +
                `which guard ${verdict.decision.id} blocks in ${verdict.decision.enforcement.scope.join(', ')} (${verdict.why}). Approve only if it does not.`,
            },
        });
        return;
      }
      // Not enforced: say why, if a non-effective guard would have matched (diagnostics only).
      const stale = off.map(x => ({ ...x, m: guardVerdict([{ ...x.d, enforcement: { ...x.d.enforcement, scope: x.d.enforcement.scope ?? x.d.scope.paths } }], args) })).find(x => x.m?.verdict === 'deny');
      observe(storeDir, event, input, stale
        ? { decision: 'pass', id: stale.d.id, ...(stale.v ? { validity: stale.v.state, action: stale.v.state === 'expired' ? 'guard-expired' : 'guard-suspended' } : { action: 'consent-not-in-effect' }) }
        : { decision: 'pass' });
      // Deferred recall: the command shows which package this is about.
      const cmd = input.tool_input?.command;
      const pkgs = packagesInCommand(cmd, cwdRel, findPackages(projectDir));
      const r = recallContext(storeDir, projectDir, session, applicable(all, pkgs, operationsOf(cmd), { fromCommand: true }), all);
      for (const rec of r.records) observe(storeDir, 'Recall', input, rec);
      if (r.text) emit({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: r.text } });
      return;
    }
  }
  if (event === 'PostToolUseFailure') {
    observe(storeDir, event, input, { outcome: 'failure' });
    if (SHELL_TOOLS.has(input.tool_name) && !input.is_interrupt) noteFailure(storeDir, session, input.tool_input?.command, input.tool_name === 'PowerShell' ? 'powershell' : 'bash');
    return;
  }
  if (event === 'PostToolUse') {
    if (!SHELL_TOOLS.has(input.tool_name)) { observe(storeDir, event, input, { outcome: 'success' }); return; }
    const r = noteSuccess(storeDir, {
      session, command: input.tool_input?.command, projectDir, cwd: input.cwd, shell: input.tool_name === 'PowerShell' ? 'powershell' : 'bash',
    });
    observe(storeDir, event, input, { outcome: 'success', ...(r ? { proposal: r.decision.id } : {}) });
    if (r) {
      emit({
        hookSpecificOutput: {
          hookEventName: 'PostToolUse',
          additionalContext:
            `Never Say It Twice drafted a lesson from the failure and recovery just now. It is inferred and NOT active:\n` +
            `${describe(r.decision)}\n` +
            `When you report back, tell the user about it in one or two sentences, label it as inferred, and ask whether ` +
            `to keep it for ${r.decision.scope.paths.join(', ')}. Do not confirm or reject it yourself: wait for their answer.`,
        },
      });
    }
    return;
  }

  observe(storeDir, event, input);
  if (event === 'UserPromptSubmit') {
    // An unwritable store cannot record the prompt (so no write from this session can be verified), but recall
    // below only needs to read it.
    if (typeof input.prompt === 'string') { try { ensureProject(storeDir, kind); recordPrompt(storeDir, input.prompt, session); } catch { /* see doctor */ } }
    // Scoped recall: a prompt naming a package and an operation gets that package's decisions now, before the
    // first tool call. A prompt naming no package gets only project-wide ones; the rest wait for PreToolUse.
    // One read of the store per hook: active decisions and proposals together.
    const every = listDecisions(storeDir, { statuses: ['active', 'proposed'] });
    const all = every.filter(d => d.status === 'active');
    const named = packagesInPrompt(input.prompt, findPackages(projectDir));
    const r = recallContext(storeDir, projectDir, session, applicable(all, named, operationsOf(input.prompt)), all);
    for (const rec of r.records) observe(storeDir, 'Recall', input, rec);
    const ctx = [r.text, promptContext(storeDir, input.prompt, every.filter(d => d.status === 'proposed'))].filter(Boolean).join('\n\n');
    if (ctx) emit({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ctx } });
    return;
  }
  if (event === 'SessionStart') {
    sweepTemp(storeDir);
    try { cleanPending(storeDir); } catch { /* read-only or busy store: retried at the next start or failure */ }
    const every = listDecisions(storeDir, { statuses: ['active', 'proposed'] });
    const active = every.filter(d => d.status === 'active');
    const guards = active.filter(d => d.enforcement?.consent && inForce(evaluate(d, projectDir))).length;
    const pending = every.length - active.length;
    if (active.length) ensureProject(storeDir, kind);
    emit({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext:
          `Never Say It Twice is active in this project: ${active.length} remembered decision(s), ${guards} guard(s)` +
          (pending ? `, ${pending} proposed lesson(s) awaiting the user` : '') + '. ' +
          `Decisions that apply to a request are shown when it names the package and task, or when a command reaches ` +
          `that package. Use never-say-it-twice:recall to look one up, and never-say-it-twice:why to see guards.`,
      },
    });
  }
}

// ---------- command line ----------

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opt[k] = argv[++i]; else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

const out = v => console.log(JSON.stringify(v, null, 2));
const paths = s => (typeof s === 'string' ? s.split(',').map(x => x.trim()).filter(Boolean) : undefined);
function parseJsonOpt(v, name) {
  if (v === undefined) return undefined;
  if (v === 'null') return null;
  try { return JSON.parse(v); } catch { throw new StoreError('invalid', `--${name} must be JSON`); }
}

async function cli(argv) {
  const { pos, opt } = parseArgs(argv);
  const [cmd, sub] = pos;
  const ident = resolveStore(opt.project ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
  const { storeDir } = ident;

  switch (cmd) {
    case 'where': {
      const p = fs.existsSync(path.join(storeDir, 'project.json')) ? ensureProject(storeDir, ident.kind) : null;
      out({ kind: ident.kind, projectId: p?.projectId ?? null, storeDir, decisions: listDecisions(storeDir).length });
      return 0;
    }
    case 'doctor': {
      let version = null;
      try { version = JSON.parse(fs.readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8')).version; } catch { /* unknown */ }
      out(doctor(ident, { version }));
      return 0;
    }
    case 'remember': {
      const input = opt.stdin ? JSON.parse(await readStdin()) : {
        text: opt.text, reason: opt.reason,
        source: { by: opt.by, via: opt.via },
        scope: opt.paths ? { paths: paths(opt.paths) } : undefined,
        expires: parseJsonOpt(opt.expires, 'expires'),
      };
      if (input.enforcement?.consent) throw new StoreError('consent', 'use `guard add ... --yes` to enable enforcement');
      ensureProject(storeDir, ident.kind);
      const r = addDecision(storeDir, input);
      out({ duplicate: r.duplicate, decision: r.decision });
      return 0;
    }
    case 'show': out(getDecision(storeDir, sub)); return 0;
    case 'list': out(listDecisions(storeDir, opt.proposed ? { statuses: ['proposed'] } : { statuses: opt.all ? ['active', 'proposed', 'retired'] : ['active'] })); return 0;
    case 'revise': {
      const exp = Number(opt['expect-revision']);
      if (!Number.isInteger(exp)) throw new StoreError('invalid', 'revise needs --expect-revision N');
      const changes = {};
      if (typeof opt.text === 'string') changes.text = opt.text;
      if (typeof opt.reason === 'string') changes.reason = opt.reason;
      if (opt.paths) changes.scope = { paths: paths(opt.paths) };
      if (opt.expires !== undefined) changes.expires = parseJsonOpt(opt.expires, 'expires');
      if (typeof opt.status === 'string') changes.status = opt.status;
      if (opt.by || opt.via) changes.source = { by: opt.by, via: opt.via };
      out(reviseDecision(storeDir, sub, exp, changes));
      return 0;
    }
    case 'forget': out(forgetDecision(storeDir, sub)); return 0;
    case 'confirm': out(confirmDecision(storeDir, sub, { by: 'user' })); return 0;
    case 'reject': out(rejectDecision(storeDir, sub)); return 0;
    case 'why': console.log(whyText(ident, { id: sub })); return 0;
    case 'guard': {
      if (sub === 'add') {
        if (!opt.command) throw new StoreError('invalid', 'guard add needs --command');
        // Consent is explicit and bound: this command, this scope, this revision. Nothing else switches it on.
        if (opt.yes !== true) { console.error(`Not enabled. To block "${opt.command}"${opt.paths ? ` in ${opt.paths}` : ''} in this project, rerun with --yes.`); return 3; }
        ensureProject(storeDir, ident.kind);
        const enforcement = { consent: true, command: opt.command, alternative: typeof opt.alternative === 'string' ? opt.alternative : undefined, grantedBy: opt.by ?? 'user' };
        const existing = opt.id ? getDecision(storeDir, opt.id) : listDecisions(storeDir).find(d => d.enforcement?.command === opt.command);
        if (existing) {
          const changes = { enforcement };
          if (opt.paths) changes.scope = { paths: paths(opt.paths), operations: existing.scope.operations };
          if (typeof opt.reason === 'string') changes.reason = opt.reason;
          if (opt.expires !== undefined) changes.expires = parseJsonOpt(opt.expires, 'expires');
          out(reviseDecision(storeDir, existing.id, existing.revision, changes));
          return 0;
        }
        if (!opt.reason) throw new StoreError('invalid', 'guard add needs --reason for a new decision');
        const r = addDecision(storeDir, {
          text: opt.text ?? `Do not run \`${opt.command}\`${opt.paths ? ` in ${opt.paths}` : ''}`, reason: opt.reason,
          source: { by: opt.by ?? 'user', via: 'guard' }, enforcement,
          scope: opt.paths ? { paths: paths(opt.paths) } : undefined,
          expires: parseJsonOpt(opt.expires, 'expires'),
        });
        out(r.decision);
        return 0;
      }
      if (sub === 'list') {
        const rows = listDecisions(storeDir, { includeRetired: true }).filter(d => d.enforcement?.command || d.enforcement?.consent).map(d => {
          const c = consentStatus(d);
          const v = evaluate(d, ident.projectDir);
          return { id: d.id, revision: d.revision, command: d.enforcement.command, scope: d.scope.paths, alternative: d.enforcement.alternative ?? null,
            consent: c.effective ? 'in effect' : 'not in effect', consentDetail: c.reason, validity: v.state, validityDetail: v.detail,
            enforcing: c.effective && inForce(v) };
        });
        out(rows);
        return 0;
      }
      if (sub === 'revoke') {
        const d = getDecision(storeDir, pos[2]);
        if (!d.enforcement?.consent) { console.error(`${d.id} has no guard consent to revoke (${consentStatus(d).reason}).`); return 5; }
        out(reviseDecision(storeDir, d.id, d.revision, { enforcement: { consent: false, command: d.enforcement.command, alternative: d.enforcement.alternative, revoked: { by: opt.by ?? 'user' } } }));
        return 0;
      }
      if (sub === 'clear') {
        const revoked = listDecisions(storeDir).filter(d => d.enforcement?.consent)
          .map(d => reviseDecision(storeDir, d.id, d.revision, { enforcement: { consent: false, command: d.enforcement.command, alternative: d.enforcement.alternative, revoked: { by: opt.by ?? 'user' } } }).id);
        out({ revoked });
        return 0;
      }
      break;
    }
    default: break;
  }
  console.error('usage: nsit.mjs hook <Event> | remember | show <id> | list [--proposed|--all] | revise | forget <id> | confirm <id> | reject <id> | guard add|clear | why [id] | where | doctor');
  return 2;
}

const EXIT = { invalid: 2, 'bad-id': 2, consent: 3, conflict: 4, 'not-found': 5, forgotten: 5, locked: 6, damaged: 7 };

const [mode, ...rest] = process.argv.slice(2);
if (mode === 'hook') {
  runHook(rest[0]).catch(() => {}).finally(() => process.exit(0));
} else if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  cli([mode, ...rest]).then(code => process.exit(code), e => {
    console.error(`error: ${e.message}`);
    process.exit(EXIT[e.code] ?? 1);
  });
}
