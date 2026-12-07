// Opt-in command guards: does this shell command run the command the user approved a guard for?
//
// A guard is consent the user gave at their own terminal (`nsit.mjs guard add ... --yes`), bound to:
//   - the exact command (as typed, resolved against the project root),
//   - the decision's scope at that moment (e.g. apps/web/**),
//   - the decision revision it was given for.
// Any later revision of the decision, a different command or a different scope means no consent: the user has
// to approve again. Expiry is evaluated separately, right before each decision (nsit.mjs).
//
// Supported command forms (Bash and PowerShell):
//   node <script> [args]            the script path is resolved against the effective folder; extra args still match
//   cd / Set-Location / sl / pushd / Push-Location <dir>, then the command (chained with && ; or newline)
//   & node ...   (PowerShell call operator)        FOO=1 node ...   env FOO=1 node ...   time / command node ...
//   npm test | npm t | npm run <s> | npm run-script <s>, with --prefix <dir> or -w/--workspace <name|dir>;
//   pnpm [run] <s> with -C/--dir <dir> or --filter <name>; yarn [run] <s>, yarn --cwd <dir>, yarn workspace <name> <s>
//     -> the package.json script is read and checked the same way (two levels deep)
//   bash -c "...", sh -c "...", pwsh/powershell -Command "..." / -c "..."  -> the inner command is checked
// Opaque forms (the guard cannot tell what runs): $(...), backticks (Bash), <(...), eval, Invoke-Expression/iex,
//   cmd /c, Start-Process, xargs, a variable as the program, node -e/-p inline code. If such a segment mentions the
//   guarded script, the verdict is "ask" (Claude Code's normal approval); otherwise it is not ours to judge.
// Text that only mentions the command (echo "...", git commit -m "...", a file path argument) is not a match.
import fs from 'node:fs';
import path from 'node:path';

// ---------- tokenizing ----------

// Split into segments on unquoted && || ; | newline (and a lone & in Bash), keeping quotes inside tokens.
export function splitSegments(command, shell) {
  const s = String(command ?? '');
  const segs = [];
  let cur = '', q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1];
    if (q) {
      cur += c;
      if (shell === 'bash' && q === '"' && c === '\\') { cur += n ?? ''; i++; continue; }
      if (shell === 'powershell' && c === '`') { cur += n ?? ''; i++; continue; }
      if (c === q) q = null;
      continue;
    }
    if (c === "'" || c === '"') { q = c; cur += c; continue; }
    if (shell === 'bash' && c === '\\' && n !== undefined && n !== '\n') { cur += c + n; i++; continue; }
    if ((c === '&' && n === '&') || (c === '|' && n === '|')) { segs.push(cur); cur = ''; i++; continue; }
    if (c === ';' || c === '\n' || c === '|') { segs.push(cur); cur = ''; continue; }
    if (c === '&' && shell === 'bash' && n !== '>' && s[i - 1] !== '>') { segs.push(cur); cur = ''; continue; }
    cur += c;
  }
  segs.push(cur);
  return segs.map(x => x.trim()).filter(Boolean);
}

// Words of one segment, quotes removed. Bash: backslash escapes outside single quotes. PowerShell: backtick.
export function words(segment, shell) {
  const out = [];
  let cur = null, q = null;
  const s = segment;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) { q = null; continue; }
      if (shell === 'bash' && q === '"' && c === '\\' && /["\\$`]/.test(s[i + 1] ?? '')) { cur += s[++i]; continue; }
      if (shell === 'powershell' && c === '`' && i + 1 < s.length) { cur += s[++i]; continue; }
      cur += c; continue;
    }
    if (/\s/.test(c)) { if (cur !== null) { out.push(cur); cur = null; } continue; }
    if (c === "'" || c === '"') { q = c; cur = cur ?? ''; continue; }
    if (shell === 'bash' && c === '\\' && i + 1 < s.length) { cur = (cur ?? '') + s[++i]; continue; }
    if (shell === 'powershell' && c === '`' && i + 1 < s.length) { cur = (cur ?? '') + s[++i]; continue; }
    cur = (cur ?? '') + c;
  }
  if (cur !== null) out.push(cur);
  return out;
}

const base = p => String(p).replace(/^.*[\\/]/, '').toLowerCase().replace(/\.(exe|cmd|ps1)$/, '');
const CD = new Set(['cd', 'chdir', 'pushd', 'set-location', 'sl', 'push-location']);
const OPAQUE_PROGRAMS = new Set(['eval', 'invoke-expression', 'iex', 'cmd', 'start-process', 'start', 'xargs', 'source', '.']);
const NESTED = new Set(['bash', 'sh', 'zsh', 'pwsh', 'powershell']);

function opaqueText(segment, shell) {
  if (/\$\(|<\(|>\(/.test(segment)) return 'command substitution';
  if (shell === 'bash' && /`/.test(segment.replace(/'[^']*'/g, ''))) return 'backtick substitution';
  return null;
}

// ---------- resolving what runs ----------

// The project dir is a real path (identity.mjs); a command may spell a path through a symlink (a symlinked home or
// /tmp, or the project opened through a link). Resolve the longest existing part before comparing.
export function realish(p) {
  try { return fs.realpathSync.native(p); } catch { /* not there (yet) */ }
  try { return path.join(fs.realpathSync.native(path.dirname(p)), path.basename(p)); } catch { return p; }
}
const rel = (projectDir, abs) => path.relative(projectDir, realish(abs)).replace(/\\/g, '/');
// PowerShell takes \ as a folder separator on every host; Node's path module does so only on Windows, so PowerShell
// path arguments are turned to / before resolving. Bash arguments are left as words() produced them.
const asPath = (a, shell) => (shell === 'powershell' ? String(a).replace(/\\/g, '/') : a);

function readScripts(projectDir, pkgRel) {
  try { return JSON.parse(fs.readFileSync(path.join(projectDir, pkgRel, 'package.json'), 'utf8')).scripts ?? {}; } catch { return {}; }
}

function packageDirByName(projectDir, name) {
  const want = String(name).toLowerCase().replace(/^@[^/]+\//, '');
  const direct = path.join(projectDir, name);
  if (fs.existsSync(path.join(direct, 'package.json'))) return rel(projectDir, direct);
  for (const top of ['apps', 'packages', 'services', 'libs', '']) {
    let entries = [];
    try { entries = fs.readdirSync(path.join(projectDir, top), { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const r = top ? `${top}/${e.name}` : e.name;
      try {
        const pj = JSON.parse(fs.readFileSync(path.join(projectDir, r, 'package.json'), 'utf8'));
        if (e.name.toLowerCase() === want || String(pj.name ?? '').toLowerCase().replace(/^@[^/]+\//, '') === want) return r;
      } catch { /* not a package */ }
    }
  }
  return null;
}

// A package-manager call: which package folder and which script? null if not a script run we understand.
function packageScript(argv, cwdRel, projectDir, shell) {
  const pm = base(argv[0]);
  if (!['npm', 'pnpm', 'yarn'].includes(pm)) return null;
  let dir = cwdRel, script = null;
  const rest = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    const val = () => argv[++i];
    if (['--prefix', '-C', '--dir', '--cwd'].includes(a)) { const v = val(); dir = rel(projectDir, path.resolve(projectDir, cwdRel, asPath(v ?? '.', shell))); continue; }
    if (/^--(prefix|dir|cwd)=/.test(a)) { dir = rel(projectDir, path.resolve(projectDir, cwdRel, asPath(a.split('=')[1], shell))); continue; }
    if (['-w', '--workspace', '--filter', '-F'].includes(a)) { const v = val(); dir = packageDirByName(projectDir, v) ?? (v && fs.existsSync(path.join(projectDir, v)) ? v.replace(/\\/g, '/') : dir); continue; }
    if (/^--(workspace|filter)=/.test(a)) { const v = a.split('=')[1]; dir = packageDirByName(projectDir, v) ?? dir; continue; }
    if (pm === 'yarn' && a === 'workspace') { dir = packageDirByName(projectDir, val()) ?? dir; continue; }
    rest.push(a);
  }
  const [sub, name] = rest;
  if (['test', 't', 'tst'].includes(sub)) script = 'test';
  else if (['run', 'run-script', 'rum', 'urn'].includes(sub)) script = name;
  else if ((pm === 'pnpm' || pm === 'yarn') && sub && !sub.startsWith('-')) script = sub;
  if (!script) return null;
  const text = readScripts(projectDir, dir)[script];
  return text ? { dir, script, text } : { dir, script, text: null };
}

// Every concrete invocation a command makes: [{ kind:'node', script, args, cwd, segment } | { kind:'other', argv, cwd,
// segment } | { kind:'opaque', why, segment }]. cwd and script are project-relative ('' is the root).
export function invocations(command, { shell = 'bash', cwdRel = '', projectDir, depth = 0 } = {}) {
  const out = [];
  let cwd = cwdRel;
  for (const segment of splitSegments(command, shell)) {
    const why = opaqueText(segment, shell);
    if (why) { out.push({ kind: 'opaque', why, segment }); continue; }
    let argv = words(segment, shell);
    if (shell === 'powershell' && argv[0] === '&') argv = argv.slice(1);
    while (argv.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0]) || ['env', 'time', 'command', 'nohup'].includes(base(argv[0])))) argv = argv.slice(1);
    if (!argv.length) continue;
    const prog = base(argv[0]);
    if (/^\$/.test(argv[0])) { out.push({ kind: 'opaque', why: 'a variable as the program', segment }); continue; }
    if (CD.has(prog)) {
      const target = argv.slice(1).find(a => !a.startsWith('-'));
      if (!target || target.startsWith('~') || target.startsWith('$')) { cwd = null; continue; }
      cwd = cwd === null && !path.isAbsolute(target) ? null : rel(projectDir, path.resolve(projectDir, cwd ?? '', asPath(target, shell)));
      continue;
    }
    if (OPAQUE_PROGRAMS.has(prog)) { out.push({ kind: 'opaque', why: `${prog} runs text the guard cannot read`, segment }); continue; }
    if (NESTED.has(prog)) {
      const i = argv.findIndex((a, k) => k > 0 && /^(-c|-command|-Command|-C|\/c)$/i.test(a));
      if (i > 0 && argv[i + 1] !== undefined && depth < 2) {
        const inner = argv.slice(i + 1).join(' ');
        const innerShell = ['pwsh', 'powershell'].includes(prog) ? 'powershell' : 'bash';
        out.push(...invocations(inner, { shell: innerShell, cwdRel: cwd, projectDir, depth: depth + 1 }));
      } else if (argv.length > 1) out.push({ kind: 'opaque', why: `${prog} runs a script or input the guard cannot read`, segment });
      continue;
    }
    if (cwd === null) { out.push({ kind: 'opaque', why: 'the folder it runs in is unknown', segment }); continue; }
    if (prog === 'node') {
      let i = 1;
      for (; i < argv.length; i++) {
        const a = argv[i];
        if (['-e', '--eval', '-p', '--print'].includes(a)) { out.push({ kind: 'opaque', why: 'inline code (node -e)', segment }); i = -1; break; }
        if (['-r', '--require', '--import', '--loader', '--experimental-loader', '-C', '--conditions', '--env-file'].includes(a)) { i++; continue; }
        if (a.startsWith('-')) continue;
        break;
      }
      if (i === -1) continue;
      if (i >= argv.length) { out.push({ kind: 'other', argv, cwd, segment }); continue; }
      const script = rel(projectDir, path.resolve(projectDir, cwd, asPath(argv[i], shell)));
      out.push({ kind: 'node', script, args: argv.slice(i + 1), cwd, segment });
      continue;
    }
    const ps = packageScript(argv, cwd, projectDir, shell);
    if (ps) {
      out.push({ kind: 'other', argv, cwd: ps.dir, segment });
      if (ps.text && depth < 2) out.push(...invocations(ps.text, { shell: 'bash', cwdRel: ps.dir, projectDir, depth: depth + 1 }).map(x => ({ ...x, via: `${base(argv[0])} script "${ps.script}" in ${ps.dir || '.'}`, segment })));
      continue;
    }
    out.push({ kind: 'other', argv, cwd, segment });
  }
  return out;
}

// ---------- consent ----------

const sameSet = (a, b) => a.length === b.length && [...a].sort().join('\u0000') === [...b].sort().join('\u0000');

// Is this decision's guard consent in effect? { effective, reason }
export function consentStatus(d) {
  const e = d?.enforcement ?? {};
  if (!e.consent) {
    if (e.revoked) return { effective: false, reason: `revoked by ${e.revoked.by} on ${String(e.revoked.at).slice(0, 10)}` };
    if (e.lapsed) return { effective: false, reason: e.lapsed.reason };
    return { effective: false, reason: 'no guard consent' };
  }
  if (d.status !== 'active') return { effective: false, reason: `decision is ${d.status}` };
  if (!e.command) return { effective: false, reason: 'consent names no command' };
  if (!Number.isInteger(e.boundRevision)) return { effective: false, reason: 'consent predates revision binding; approve again' };
  if (e.boundRevision !== d.revision) return { effective: false, reason: `consent was for revision ${e.boundRevision}; the decision is now at revision ${d.revision}` };
  if (!Array.isArray(e.scope) || !sameSet(e.scope, d.scope.paths)) return { effective: false, reason: `consent was for scope ${(e.scope ?? []).join(', ') || '(none)'}; the decision now applies to ${d.scope.paths.join(', ')}` };
  return { effective: true, reason: `approved by ${e.grantedBy} on ${String(e.grantedAt).slice(0, 10)} for revision ${e.boundRevision}` };
}

// ---------- matching ----------

const globRe = g => new RegExp('^' + String(g).split('**').map(p => p.split('*').map(x => x.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*') + '$', 'i');
const covered = (paths, relPath) => paths.some(p => p === '**' || globRe(p).test(relPath) || globRe(p).test(relPath + '/') || globRe(p).test(relPath + '/x'));
const eqPath = (a, b) => a.toLowerCase() === b.toLowerCase();

// The guarded command, resolved once against the project root.
export function guardedSpec(d, projectDir) {
  const inv = invocations(d.enforcement.command, { shell: 'bash', projectDir }).filter(x => x.kind !== 'opaque');
  return inv[0] ?? null;
}

function matches(spec, inv, scope) {
  if (spec.kind === 'node' && inv.kind === 'node') {
    return eqPath(spec.script, inv.script) && spec.args.every((a, i) => inv.args[i] === a) && covered(scope, inv.script);
  }
  if (spec.kind === 'other' && inv.kind === 'other') {
    return base(spec.argv[0]) === base(inv.argv[0]) && spec.argv.slice(1).every((a, i) => inv.argv[i + 1] === a) && covered(scope, inv.cwd || '.');
  }
  return false;
}

// The guarded script's tail ("scripts/test.mjs"), to notice it inside text the guard cannot read.
const mentionKey = spec => (spec.kind === 'node' ? spec.script.split('/').slice(-2).join('/') : spec.argv.join(' ')).toLowerCase();

// Verdict for one shell command against guards whose consent is in effect and whose condition holds.
// -> { verdict: 'deny', decision, invocation } | { verdict: 'ask', decision, why, segment } | null
export function guardVerdict(guards, { tool, command, cwdRel = '', projectDir }) {
  const shell = tool === 'PowerShell' ? 'powershell' : 'bash';
  const invs = invocations(command, { shell, cwdRel, projectDir });
  for (const d of guards) {
    const spec = guardedSpec(d, projectDir);
    if (!spec) continue;
    const hit = invs.find(inv => matches(spec, inv, d.enforcement.scope));
    if (hit) return { verdict: 'deny', decision: d, invocation: hit, spec };
    const key = mentionKey(spec);
    const unclear = invs.find(inv => inv.kind === 'opaque' && inv.segment.replace(/\\/g, '/').toLowerCase().includes(key));
    if (unclear) return { verdict: 'ask', decision: d, why: unclear.why, segment: unclear.segment, spec };
  }
  return null;
}
