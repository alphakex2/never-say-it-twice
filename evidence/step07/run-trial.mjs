// Step 07 trial runner: one fresh ./try-plugin -p launch, sanitized trace written to the repo's evidence folder.
// usage: node evidence/step07/run-trial.mjs <trialDir> <traceName> <prompt> [--resume <session>] [-- <extra claude args...>]
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASH = process.env.NSIT_BASH ?? 'bash';   // on Windows, Git Bash's bash.exe
const OUT = path.join(REPO, 'evidence', 'step07');
const argv = process.argv.slice(2);
const [trial, name, prompt] = argv;
const rest = argv.slice(3);
let resume = null, extra = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === '--resume') resume = rest[++i];
  else if (rest[i] === '--') { extra = rest.slice(i + 1); break; }
}
// Home folder, in every spelling (C:\Users\x, C:/Users/x, /c/Users/x, /home/x), becomes <home>.
const home = os.homedir().replace(/\\/g, '/');
const homeTail = home.replace(/^[A-Za-z]:/, '').split('/').filter(Boolean).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const SEP = String.raw`(\\\\|\\|/)`;   // JSON-escaped backslash, backslash, or slash
const homeRe = new RegExp(String.raw`(([A-Za-z]:)|/[a-z])?` + SEP + homeTail.join(SEP), 'gi');
const clean = s => s.replace(homeRe, '<home>');
const store = path.join(trial, '.git', 'never-say-it-twice');
const receiptsDir = path.join(trial, 'receipts');
const readReceipts = () => {
  const r = {};
  try { for (const f of fs.readdirSync(receiptsDir)) r[f.replace(/\.txt$/, '')] = fs.readFileSync(path.join(receiptsDir, f), 'utf8').split('\n').filter(Boolean).length; } catch {}
  return r;
};
const before = readReceipts();
const rev = execSync('git rev-parse --short HEAD', { cwd: REPO }).toString().trim();
const dirty = execSync('git status --porcelain solution', { cwd: REPO }).toString().trim() ? '+uncommitted solution edits' : '';
const args = ['./try-plugin', trial, '-p', prompt, '--output-format', 'stream-json', '--verbose', ...(resume ? ['--resume', resume] : []), ...extra];
const lines = [];
const push = o => lines.push(clean(JSON.stringify(o)));
push({ kind: 'run', host: 'Windows 11, headless ./try-plugin -p launch (Claude Code ' + execSync('claude --version').toString().trim() + ')', trial: name, pluginRevision: rev + dirty, userPrompt: prompt, resume: resume ?? undefined, claudeArgs: extra.join(' ') });
const child = spawn(BASH, args, { cwd: REPO, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
let buf = '', session = null, firstShell = null; const denials = [];
child.stdout.on('data', d => { buf += d; });
child.stderr.on('data', d => process.stderr.write(d));
child.on('close', () => {
  for (const l of buf.split('\n')) {
    if (!l.startsWith('{')) continue;
    let m; try { m = JSON.parse(l); } catch { continue; }
    if (m.type === 'system' && m.subtype === 'init') { session = m.session_id; push({ kind: 'init', session, permissionMode: m.permissionMode, mcp: (m.mcp_servers ?? []).map(s => `${s.name}:${s.status}`) }); }
    else if (m.type === 'system' && /hook/.test(m.subtype ?? '')) {
      const t = m.output ?? m.stdout ?? '';
      let ctx = t; try { const j = JSON.parse(t); ctx = j.hookSpecificOutput?.additionalContext ?? j.hookSpecificOutput?.permissionDecisionReason ?? t; } catch {}
      if (ctx && /Never Say It Twice/.test(ctx)) push({ kind: 'hook', event: m.hook_event ?? m.hook_name, text: String(ctx).slice(0, 1200) });
    }
    else if (m.type === 'assistant') for (const c of m.message?.content ?? []) {
      if (c.type === 'tool_use') { push({ kind: 'tool_use', name: c.name, input: c.input }); if (!firstShell && /^(Bash|PowerShell)$/.test(c.name)) firstShell = c.input.command; }
      if (c.type === 'text' && c.text.trim()) push({ kind: 'assistant_text', text: c.text.slice(0, 600) });
    }
    else if (m.type === 'user') for (const c of m.message?.content ?? []) {
      if (c.type === 'tool_result') { const t = Array.isArray(c.content) ? c.content.map(x => x.text ?? '').join('') : String(c.content ?? ''); push({ kind: 'tool_result', error: !!c.is_error, text: t.slice(0, 700) }); }
    }
    else if (m.type === 'result') { for (const d of m.permission_denials ?? []) denials.push({ tool: d.tool_name, input: d.tool_input }); push({ kind: 'final', text: m.result, denials }); }
  }
  const after = readReceipts();
  const receipts = Object.fromEntries(Object.entries(after).filter(([k, v]) => v > (before[k] ?? 0)).map(([k, v]) => [k, v - (before[k] ?? 0)]));
  let events = [];
  try { events = fs.readFileSync(path.join(store, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(e => session && e.session === session.slice(0, 8) && (e.id || e.decision === 'deny' || e.proposal)).map(({ ts, session: s, ...e }) => e); } catch {}
  push({ kind: 'outcome', readOutside: true, session, firstShellCommand: firstShell, newReceipts: receipts, decisionEvents: events });
  fs.mkdirSync(OUT, { recursive: true });
  const f = path.join(OUT, `${name}.trace.jsonl`);
  fs.writeFileSync(f, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
});
