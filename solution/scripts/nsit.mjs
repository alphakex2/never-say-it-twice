#!/usr/bin/env node
// Never Say It Twice: single entry point for hooks and the command line.
//   node nsit.mjs hook <EventName>      called by hooks/hooks.json, reads the hook JSON on stdin
//   node nsit.mjs why [--project DIR]   list active guards and the reason behind each
//   node nsit.mjs guard add --project DIR --command "<prefix>" --reason "<why>" --yes
//   node nsit.mjs guard clear --project DIR
//
// Step 02 prototype: guards live in <project>/.claude/never-say-it-twice/guards.json and sanitized hook
// observations in events.jsonl next to it. Persistent memory storage arrives in Step 03.
// Hooks never fail closed: any internal error lets the tool call proceed.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const STATE_DIR = path.join('.claude', 'never-say-it-twice');

function stateDir(project) { return path.join(project, STATE_DIR); }

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, file); // atomic replace on the same volume
}

function loadGuards(project) {
  return readJson(path.join(stateDir(project), 'guards.json'), { guards: [] }).guards ?? [];
}

// Split a shell command into simple segments and normalise each one, so that
// "cd x && node ./scripts/a.mjs" still matches the guard "node scripts/a.mjs".
export function segments(command) {
  return String(command ?? '')
    .split(/&&|\|\||;|\||\n/)
    .map(s => s.trim().replace(/\s+/g, ' ').replace(/(^| )\.\//g, '$1').replace(/\\/g, '/'))
    .filter(Boolean);
}

export function matchGuard(guards, toolName, toolInput) {
  if (toolName !== 'Bash') return null;
  const segs = segments(toolInput?.command);
  for (const g of guards) {
    if (!g.enabled || !g.command) continue;
    const want = segments(g.command)[0];
    if (segs.some(s => s === want || s.startsWith(want + ' '))) return g;
  }
  return null;
}

// Sanitized observation: event and tool names, outcome, sizes. Never prompt text, command text or output.
function observe(project, event, input, extra = {}) {
  try {
    const line = {
      ts: new Date().toISOString(),
      event,
      session: String(input.session_id ?? '').slice(0, 8),
      ...(input.tool_name ? { tool: input.tool_name } : {}),
      ...(input.source ? { source: input.source } : {}),
      ...(typeof input.prompt === 'string' ? { promptChars: input.prompt.length } : {}),
      ...(input.tool_name === 'Bash' && input.tool_input?.command
        ? { commandHead: String(input.tool_input.command).trim().split(/\s+/)[0].slice(0, 32) } : {}),
      ...extra,
    };
    fs.mkdirSync(stateDir(project), { recursive: true });
    fs.appendFileSync(path.join(stateDir(project), 'events.jsonl'), JSON.stringify(line) + '\n');
  } catch { /* observation is best effort */ }
}

function emit(obj) { process.stdout.write(JSON.stringify(obj)); }

async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data ? JSON.parse(data) : {};
}

async function runHook(event) {
  let input = {};
  try { input = await readStdin(); } catch { /* malformed input: treat as empty */ }
  const project = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();

  if (event === 'PreToolUse') {
    const g = matchGuard(loadGuards(project), input.tool_name, input.tool_input);
    observe(project, event, input, g ? { decision: 'deny', guard: g.id } : { decision: 'pass' });
    if (g) {
      emit({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason:
            `Never Say It Twice guard ${g.id}: "${g.command}" is blocked in this project. Why: ${g.reason} ` +
            `(enabled by ${g.enabledBy} on ${g.enabledAt}). Do not retry it; ask the user to lift the guard.`,
        },
      });
    }
    return;
  }

  if (event === 'PostToolUseFailure') {
    observe(project, event, input, { outcome: 'failure' });
    return;
  }

  if (event === 'PostToolUse') {
    observe(project, event, input, { outcome: 'success' });
    return;
  }

  observe(project, event, input);
  if (event === 'SessionStart') {
    const n = loadGuards(project).filter(g => g.enabled).length;
    emit({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext:
          `Never Say It Twice is active in this project (${n} active guard${n === 1 ? '' : 's'}). ` +
          `Use the never-say-it-twice:why skill to see what is guarded and why.`,
      },
    });
  }
}

function arg(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function cli(argv) {
  const [cmd, sub, ...rest] = argv;
  const args = [sub, ...rest];
  const project = path.resolve(arg(args, '--project') ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
  const file = path.join(stateDir(project), 'guards.json');

  if (cmd === 'why') {
    const guards = loadGuards(project).filter(g => g.enabled);
    if (!guards.length) { console.log('No active guards in this project.'); return 0; }
    for (const g of guards) {
      console.log(`${g.id}: blocks "${g.command}"\n  why: ${g.reason}\n  enabled by ${g.enabledBy} on ${g.enabledAt}`);
    }
    return 0;
  }

  if (cmd === 'guard' && sub === 'add') {
    const command = arg(rest, '--command');
    const reason = arg(rest, '--reason');
    if (!command || !reason) { console.error('guard add needs --command and --reason'); return 2; }
    // Consent is explicit: a guard is never switched on without --yes from the person.
    if (!rest.includes('--yes')) {
      console.error(`Not enabled. To block "${command}" in ${project}, rerun with --yes.`);
      return 3;
    }
    const data = readJson(file, { guards: [] });
    data.guards = (data.guards ?? []).filter(g => g.command !== command);
    const id = `g${data.guards.length + 1}`;
    data.guards.push({
      id, command, reason, enabled: true,
      enabledBy: arg(rest, '--by') ?? 'user', enabledAt: new Date().toISOString().slice(0, 10),
    });
    writeJson(file, data);
    console.log(`Enabled guard ${id}: blocks "${command}" in ${project}`);
    return 0;
  }

  if (cmd === 'guard' && sub === 'clear') {
    writeJson(file, { guards: [] });
    console.log('All guards cleared.');
    return 0;
  }

  console.error('usage: nsit.mjs hook <Event> | why | guard add|clear');
  return 2;
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === 'hook') {
  runHook(rest[0]).catch(() => {}).finally(() => process.exit(0));
} else if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  process.exit(cli([mode, ...rest]));
}
