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
//   guard add --command C --reason R --yes [--by WHO]     enforcement needs explicit consent (--yes)
//   guard clear                                           revokes consent on every guard (decisions stay)
//   why [id]                                              plain text: rule, reason, scope, advisory/guard, attribution
//   list --proposed | confirm <id> | reject <id>          inferred lessons: review, activate (advisory), discard
//   where                                                 which store this folder uses (kind, project id)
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
import { noteFailure, noteSuccess, proposals } from './lib/lessons.mjs';
import { describe, why as whyText } from './lib/ops.mjs';
import { evaluate, inForce } from './lib/expiry.mjs';
import { findPackages, packagesInPrompt, packagesInCommand, operationsOf, applicable, recallContext } from './lib/recall.mjs';

// ---------- conversational capture ----------

// A cheap first pass over the user's message: does it look like a lasting correction or convention? If so,
// Claude is reminded that it can save it. Claude still judges: a one-off request or a quotation is not saved.
const DIRECTIVE = /\b(use|don'?t|do not|never|always|prefer|avoid|instead|stop|must|should)\b/i;
const LASTING = /\b(because|since|so that|from now on|going forward|in this (repo|project)|every time|whenever)\b/i;
export const looksLikeRule = prompt => typeof prompt === 'string' && prompt.length < 2000 && DIRECTIVE.test(prompt) && LASTING.test(prompt);

function promptContext(storeDir, prompt) {
  const notes = [];
  if (looksLikeRule(prompt)) {
    notes.push('Never Say It Twice: if this message sets a lasting rule for this project (a correction or convention ' +
      'with a reason), save it with the never-say-it-twice:learn skill. Do not save one-off requests for this task only, ' +
      'or words the user is quoting, reporting or asking about.');
  }
  const pending = proposals(storeDir);
  if (pending.length) {
    notes.push('Never Say It Twice: proposed lesson(s) awaiting the user\'s answer (inferred, NOT active):\n' +
      pending.map(describe).join('\n') +
      '\nIf this message answers one, use the never-say-it-twice:review skill to confirm or reject it with the user\'s exact words. ' +
      'Never confirm a lesson the user has not agreed to.');
  }
  return notes.join('\n\n');
}

// ---------- guards ----------

// Split a shell command into simple segments and normalise each one, so that
// "cd x && node ./scripts/a.mjs" still matches the guard "node scripts/a.mjs".
export function segments(command) {
  return String(command ?? '')
    .split(/&&|\|\||;|\||\n/)
    .map(s => s.trim().replace(/\s+/g, ' ').replace(/(^| )\.\//g, '$1').replace(/\\/g, '/'))
    .filter(Boolean);
}

// Claude Code runs shell commands through Bash, or through PowerShell on Windows. Both are treated alike.
export const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

// A guard is an active decision whose enforcement the person consented to.
export function matchGuard(decisions, toolName, toolInput) {
  if (!SHELL_TOOLS.has(toolName)) return null;
  const segs = segments(toolInput?.command);
  for (const d of decisions) {
    const e = d.enforcement;
    if (d.status !== 'active' || !e?.consent || !e.command) continue;
    const want = segments(e.command)[0];
    if (segs.some(s => s === want || s.startsWith(want + ' '))) return d;
  }
  return null;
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
  const session = String(input.session_id ?? '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 8);

  if (event === 'PreToolUse') {
    const all = listDecisions(storeDir);
    // Guards: re-evaluated against this checkout right now, every time. An expired or unknown condition switches
    // the guard off for this call; nothing from an earlier call (or an earlier injection) is reused.
    const live = [], off = [];
    for (const d of all) {
      if (!d.enforcement?.consent) continue;
      const v = evaluate(d, projectDir);
      (inForce(v) ? live : off).push({ d, v });
    }
    const g = matchGuard(live.map(x => x.d), input.tool_name, input.tool_input);
    const stale = g ? null : off.find(x => matchGuard([x.d], input.tool_name, input.tool_input));
    observe(storeDir, event, input, g ? { decision: 'deny', id: g.id, validity: evaluate(g, projectDir).state }
      : stale ? { decision: 'pass', id: stale.d.id, validity: stale.v.state, action: stale.v.state === 'expired' ? 'guard-expired' : 'guard-suspended' }
        : { decision: 'pass' });
    if (!g && SHELL_TOOLS.has(input.tool_name)) {
      // Deferred recall: the command shows which package this is about.
      const cmd = input.tool_input?.command;
      const cwdRel = input.cwd ? path.relative(projectDir, input.cwd).replace(/\\/g, '/') : '';
      const pkgs = packagesInCommand(cmd, cwdRel && !cwdRel.startsWith('..') ? cwdRel : '', findPackages(projectDir));
      const r = recallContext(storeDir, projectDir, session, applicable(all, pkgs, operationsOf(cmd), { fromCommand: true }));
      for (const rec of r.records) observe(storeDir, 'Recall', input, rec);
      if (r.text) emit({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: r.text } });
    }
    if (g) {
      emit({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason:
            `Never Say It Twice guard ${g.id}: "${g.enforcement.command}" is blocked in this project. ` +
            `Why: ${g.reason} (rule: ${g.text}; enforcement enabled by ${g.enforcement.grantedBy} on ` +
            `${g.enforcement.grantedAt.slice(0, 10)}). Do not retry it; ask the user to lift the guard.`,
        },
      });
    }
    return;
  }
  if (event === 'PostToolUseFailure') {
    observe(storeDir, event, input, { outcome: 'failure' });
    if (SHELL_TOOLS.has(input.tool_name) && !input.is_interrupt) noteFailure(storeDir, session, input.tool_input?.command);
    return;
  }
  if (event === 'PostToolUse') {
    if (!SHELL_TOOLS.has(input.tool_name)) { observe(storeDir, event, input, { outcome: 'success' }); return; }
    const r = noteSuccess(storeDir, {
      session, command: input.tool_input?.command, projectDir, cwd: input.cwd,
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
    if (typeof input.prompt === 'string') { ensureProject(storeDir, kind); recordPrompt(storeDir, input.prompt, session); }
    // Scoped recall: a prompt naming a package and an operation gets that package's decisions now, before the
    // first tool call. A prompt naming no package gets only project-wide ones; the rest wait for PreToolUse.
    const all = listDecisions(storeDir);
    const named = packagesInPrompt(input.prompt, findPackages(projectDir));
    const r = recallContext(storeDir, projectDir, session, applicable(all, named, operationsOf(input.prompt)));
    for (const rec of r.records) observe(storeDir, 'Recall', input, rec);
    const ctx = [r.text, promptContext(storeDir, input.prompt)].filter(Boolean).join('\n\n');
    if (ctx) emit({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ctx } });
    return;
  }
  if (event === 'SessionStart') {
    sweepTemp(storeDir);
    const active = listDecisions(storeDir);
    const guards = active.filter(d => d.enforcement?.consent && inForce(evaluate(d, projectDir))).length;
    const pending = proposals(storeDir).length;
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
        if (!opt.command || !opt.reason) throw new StoreError('invalid', 'guard add needs --command and --reason');
        // Consent is explicit: enforcement is never switched on without --yes from the person.
        if (opt.yes !== true) { console.error(`Not enabled. To block "${opt.command}" in this project, rerun with --yes.`); return 3; }
        ensureProject(storeDir, ident.kind);
        const enforcement = { consent: true, command: opt.command, grantedBy: opt.by ?? 'user' };
        const existing = listDecisions(storeDir).find(d => d.enforcement?.command === opt.command);
        const d = existing
          ? reviseDecision(storeDir, existing.id, existing.revision, { enforcement, reason: opt.reason })
          : addDecision(storeDir, {
            text: opt.text ?? `Do not run \`${opt.command}\` in this project`, reason: opt.reason,
            source: { by: opt.by ?? 'user', via: 'guard' }, enforcement,
          }).decision;
        if (!existing && !d.enforcement.consent) {
          // A matching decision existed without enforcement: add consent as a new revision.
          out(reviseDecision(storeDir, d.id, d.revision, { enforcement })); return 0;
        }
        out(d);
        return 0;
      }
      if (sub === 'clear') {
        const revoked = listDecisions(storeDir).filter(d => d.enforcement?.consent)
          .map(d => reviseDecision(storeDir, d.id, d.revision, { enforcement: { consent: false } }).id);
        out({ revoked });
        return 0;
      }
      break;
    }
    default: break;
  }
  console.error('usage: nsit.mjs hook <Event> | remember | show <id> | list [--proposed|--all] | revise | forget <id> | confirm <id> | reject <id> | guard add|clear | why [id] | where');
  return 2;
}

const EXIT = { invalid: 2, 'bad-id': 2, consent: 3, conflict: 4, 'not-found': 5, forgotten: 5, locked: 6 };

const [mode, ...rest] = process.argv.slice(2);
if (mode === 'hook') {
  runHook(rest[0]).catch(() => {}).finally(() => process.exit(0));
} else if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  cli([mode, ...rest]).then(code => process.exit(code), e => {
    console.error(`error: ${e.message}`);
    process.exit(EXIT[e.code] ?? 1);
  });
}
