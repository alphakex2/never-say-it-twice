// `nsit.mjs doctor`: tell apart the ways the plugin can seem to do nothing, and say what to do about each.
//
//   hooks-never-ran     no hook event has reached this store: the plugin is not loaded for this project, or Claude
//                       was started elsewhere (a different project folder means a different store)
//   store-unreadable    the store path cannot be read: every hook passes, guards are NOT enforced
//   store-unwritable    readable but not writable for this user: recall and guards still work; nothing can be
//                       saved, and a session may be told the same decision again
//   damaged-record      a decision file that cannot be used: skipped everywhere, so its rule is neither recalled
//                       nor enforced
//   expiry-unknown      an end condition that cannot be checked here: guidance withheld, guard suspended
//   guard-revoked       consent revoked by the user: the decision is advisory
//   guard-lapsed        consent was for an earlier revision or scope: the decision is advisory until approved again
//   stale-lock / temp   left by a killed process: cleared automatically, listed so nothing looks mysterious
//
// Reads only, plus one probe file that is created and removed to test writing. Prints ids, states and file names,
// never rule text, quotes or prompt text.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { listDecisions, damagedRecords } from './store.mjs';
import { evaluate } from './expiry.mjs';
import { consentStatus } from './guard.mjs';

const ago = ts => { const s = Math.round((Date.now() - Date.parse(ts)) / 1000); return s < 120 ? `${s}s ago` : s < 7200 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`; };

function probeStore(storeDir) {
  const out = { exists: false, readable: false, writable: false };
  let st;
  try { st = fs.statSync(storeDir); } catch (e) {
    if (e.code === 'ENOENT') { out.readError = 'ENOENT: no store yet (nothing has been saved in this project)'; return out; }
    out.readError = `${e.code}: ${e.message.split(',')[0]}`;
    return out;
  }
  out.exists = true;
  if (!st.isDirectory()) { out.readError = 'ENOTDIR: the store path is a file, not a folder'; return out; }
  try { fs.readdirSync(storeDir); out.readable = true; } catch (e) { out.readError = `${e.code}: cannot list the store`; return out; }
  const probe = path.join(storeDir, `.doctor-${process.pid}-${crypto.randomBytes(3).toString('hex')}`);
  try { fs.writeFileSync(probe, '', { flag: 'wx' }); fs.rmSync(probe); out.writable = true; } catch (e) { out.writeError = `${e.code}: cannot write in the store`; }
  return out;
}

function hookActivity(storeDir) {
  const last = {};
  let lines = [];
  try { lines = fs.readFileSync(path.join(storeDir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean); } catch { /* none */ }
  for (const l of lines) {
    try { const e = JSON.parse(l); if (e.event && e.ts && e.event !== 'Recall') last[e.event] = e.ts; } catch { /* torn line */ }
  }
  return Object.fromEntries(Object.entries(last).map(([k, ts]) => [k, { at: ts, ago: ago(ts) }]));
}

export function doctor(ident, { version } = {}) {
  const { storeDir, projectDir, kind } = ident;
  const store = probeStore(storeDir);
  const problems = [];
  const fix = (problem, detail, recovery, id) => problems.push({ problem, ...(id ? { id } : {}), detail, recovery });

  if (store.exists && !store.readable) {
    fix('store-unreadable', store.readError, 'Make the store a readable folder for this user (move a file of that name aside, or fix its owner/permissions). Until then every hook passes and guards are NOT enforced.');
  } else if (store.exists && !store.writable) {
    fix('store-unwritable', store.writeError, `Give this user write access to the store (for example: chown -R "$(id -u)" <store>). Recall and guards keep working read-only; nothing can be saved, confirmed or forgotten until then.`);
  }
  const hooks = store.readable ? hookActivity(storeDir) : {};
  if (store.readable && !Object.keys(hooks).length) {
    fix('hooks-never-ran', 'no hook event has reached this store', "Start Claude in this project with the plugin enabled (/plugin, or claude --plugin-dir <full path to the plugin>). If you did, check that Claude's project folder is this one: each git repository (or folder) has its own store.");
  }
  const damaged = store.readable ? damagedRecords(storeDir) : [];
  for (const d of damaged) fix('damaged-record', d.problem, d.unclean
    ? `Start a new session once the store is writable and no other process holds its lock, so it can be cleaned; or remove it with: nsit.mjs forget ${d.id}, and save the rule again. Until then its rule is neither recalled nor enforced.`
    : `Restore decisions/${d.id}.json (for example from your editor's history), or remove it with: nsit.mjs forget ${d.id}. Until then its rule is neither recalled nor enforced.`, d.id);

  const all = store.readable ? listDecisions(storeDir, { statuses: ['active', 'proposed', 'retired'] }) : [];
  const decisions = all.map(d => {
    const v = evaluate(d, projectDir);
    const c = consentStatus(d);
    const e = d.enforcement ?? {};
    const guard = e.consent || e.command ? { consent: c.effective ? 'in effect' : 'not in effect', detail: c.reason, enforcing: d.status === 'active' && c.effective && (v.state === 'valid' || v.state === 'unconditional') } : null;
    if (d.status === 'active' && v.state === 'unknown') {
      fix('expiry-unknown', v.detail, `Restore the end condition's evidence in this checkout, or change it: nsit.mjs revise ${d.id} --expect-revision ${d.revision} --expires '<json>' (or null to remove it). Until then its guidance is withheld${guard?.consent === 'in effect' ? ' and its guard is suspended' : ''}.`, d.id);
    }
    if (d.status === 'active' && e.revoked && !e.consent) {
      fix('guard-revoked', c.reason, `Nothing to do if advice is enough. To block again: nsit.mjs guard add --id ${d.id} --command '${e.command}' --paths '${d.scope.paths.join(',')}' --yes`, d.id);
    } else if (d.status === 'active' && guard && !c.effective && !e.revoked && (e.lapsed || e.consent)) {
      fix('guard-lapsed', c.reason, `Approve this revision again if it should block: nsit.mjs guard add --id ${d.id} --command '${e.command}' --paths '${d.scope.paths.join(',')}' --yes`, d.id);
    }
    return { id: d.id, status: d.status, revision: d.revision, validity: v.state, validityDetail: v.detail, ...(guard ? { guard } : {}) };
  });

  const locks = [], temps = [];
  if (store.readable) {
    try {
      for (const n of fs.readdirSync(path.join(storeDir, 'locks'))) {
        const st = fs.statSync(path.join(storeDir, 'locks', n));
        locks.push({ name: n, age: ago(st.mtime.toISOString()) });
      }
    } catch { /* none */ }
    try { for (const n of fs.readdirSync(path.join(storeDir, 'decisions'))) if (n.endsWith('.tmp')) temps.push(n.replace(/^(d_[a-z2-7]{10}).*$/, '$1 (temp)')); } catch { /* none */ }
  }
  if (locks.length) fix('stale-lock', `${locks.length} lock file(s) present`, 'Normally cleared by the next write (a dead owner is detected at once, any lock after 10 s). Safe to delete if no Claude session is running in this project.');
  if (temps.length) fix('temp-files', `${temps.length} file(s) from an interrupted write`, 'Removed at the next session start (after a minute). The decision itself is intact: writes replace files whole.');

  const count = s => decisions.filter(d => d.status === s).length;
  return {
    plugin: { version: version ?? null, node: process.version, platform: `${process.platform}-${process.arch}` },
    project: { kind },
    store: { ...store, damaged, decisions: { active: count('active'), proposed: count('proposed'), retired: count('retired') }, locks, tempFiles: temps.length },
    hooks,
    decisions,
    problems,
    ok: problems.length === 0,
  };
}
