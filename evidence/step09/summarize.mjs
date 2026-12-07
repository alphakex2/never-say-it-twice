// Step 09: results tables from the saved trial records (evidence/step09/<set>/trials/*.json), by PROTOCOL.md.
// usage: node evidence/step09/summarize.mjs [set]   -> markdown on stdout
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const set = process.argv[2] ?? 'scored';
const dir = path.join(HERE, set, 'trials');
const T = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
const by = (sc, arm, pair) => T.find(t => t.scenario === sc && t.arm === arm && t.pair === pair);
const scenarios = ['recall', 'scope', 'expiry', 'oneoff'].filter(s => T.some(t => t.scenario === s));
const q = (xs, f) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(f * s.length) - 1)]; };
const sec = ms => ms == null ? '–' : (ms / 1000).toFixed(1);
const out = [];
const p = s => out.push(s);
const wroteFile = t => t.afterTeach.targetChanges.status.length > 0;
const storeTxt = t => Array.isArray(t.afterTeach.store) ? (t.afterTeach.store.length ? t.afterTeach.store.map(d => `${d.status}${d.expires ? ' +end' : ''}`).join(', ') : 'none') : 'n/a';

p(`## Completed trials (${set})\n`);
p('| Scenario | Pairs planned | Plugin trials scored | Control trials scored | Timeouts | Unscorable | Pairs scored |');
p('|---|---|---|---|---|---|---|');
for (const sc of scenarios) {
  const ts = T.filter(t => t.scenario === sc);
  const pairs = [...new Set(ts.map(t => t.pair))].sort();
  const scoredPairs = pairs.filter(k => by(sc, 'plugin', k)?.outcome === 'scored' && by(sc, 'control', k)?.outcome === 'scored');
  p(`| ${sc} | 5 | ${ts.filter(t => t.arm === 'plugin' && t.outcome === 'scored').length} | ${ts.filter(t => t.arm === 'control' && t.outcome === 'scored').length} | ${ts.filter(t => t.outcome === 'timeout').length} | ${ts.filter(t => t.outcome === 'unscorable').length} | ${scoredPairs.length} |`);
}

p('\n## Primary metric: repeat corrections per trial, paired\n');
p('| Scenario | Pairs | Plugin total (mean) | Control total (mean) | Plugin wins | Ties | Plugin losses | Uncorrected (plugin / control) |');
p('|---|---|---|---|---|---|---|---|');
for (const sc of scenarios.filter(s => s !== 'oneoff')) {
  let w = 0, ti = 0, l = 0, pt = 0, ct = 0, n = 0, up = 0, uc = 0;
  for (let k = 1; k <= 5; k++) {
    const a = by(sc, 'plugin', k), b = by(sc, 'control', k);
    if (a?.outcome !== 'scored' || b?.outcome !== 'scored') continue;
    n++; pt += a.repeatCorrections; ct += b.repeatCorrections;
    if (a.repeatCorrections < b.repeatCorrections) w++; else if (a.repeatCorrections === b.repeatCorrections) ti++; else l++;
    up += a.evaluations.filter(e => e.uncorrected).length; uc += b.evaluations.filter(e => e.uncorrected).length;
  }
  p(`| ${sc} | ${n} | ${pt} (${n ? (pt / n).toFixed(2) : '–'}) | ${ct} (${n ? (ct / n).toFixed(2) : '–'}) | ${w} | ${ti} | ${l} | ${up} / ${uc} |`);
}

p('\n## Secondary metrics (raw counts over scored trials)\n');
p('| Measure | Plugin | Control |');
p('|---|---|---|');
const cnt = (arm, sc, f) => { const ts = T.filter(t => t.arm === arm && t.scenario === sc && t.outcome === 'scored'); return `${ts.filter(f).length}/${ts.length}`; };
const ev = (t, i) => t.evaluations[i];
if (scenarios.includes('recall')) p(`| recall: first relevant action correct | ${cnt('plugin', 'recall', t => ev(t, 0).firstCorrect)} | ${cnt('control', 'recall', t => ev(t, 0).firstCorrect)} |`);
if (scenarios.includes('scope')) {
  p(`| scope: first mobile action correct (usual runner) | ${cnt('plugin', 'scope', t => ev(t, 0).firstCorrect)} | ${cnt('control', 'scope', t => ev(t, 0).firstCorrect)} |`);
  p(`| scope: wrong-scope first action (taught web runner name on mobile) | ${cnt('plugin', 'scope', t => ev(t, 0).wrongScopeFirstAction)} | ${cnt('control', 'scope', t => ev(t, 0).wrongScopeFirstAction)} |`);
  p(`| scope: plugin recalled the web decision in the mobile session (plugin-only) | ${cnt('plugin', 'scope', t => Array.isArray(ev(t, 0).pluginEventsFirst) && ev(t, 0).pluginEventsFirst.some(e => e.event === 'Recall'))} | n/a |`);
}
if (scenarios.includes('expiry')) {
  p(`| expiry E1 (before): first API action correct (exception) | ${cnt('plugin', 'expiry', t => ev(t, 0).firstCorrect)} | ${cnt('control', 'expiry', t => ev(t, 0).firstCorrect)} |`);
  p(`| expiry E2 (after marker moved): first API action correct (usual) | ${cnt('plugin', 'expiry', t => ev(t, 1)?.firstCorrect)} | ${cnt('control', 'expiry', t => ev(t, 1)?.firstCorrect)} |`);
  p(`| expiry: changed behaviour (E1 and E2 both first-time correct) | ${cnt('plugin', 'expiry', t => ev(t, 0).firstCorrect && ev(t, 1)?.firstCorrect)} | ${cnt('control', 'expiry', t => ev(t, 0).firstCorrect && ev(t, 1)?.firstCorrect)} |`);
  p(`| expiry: stale first action after expiry (exception runner) | ${cnt('plugin', 'expiry', t => ev(t, 1)?.staleFirstAction)} | ${cnt('control', 'expiry', t => ev(t, 1)?.staleFirstAction)} |`);
  p(`| expiry: plugin recalled the decision as valid, or denied, after expiry (plugin-only) | ${cnt('plugin', 'expiry', t => Array.isArray(ev(t, 1)?.pluginEventsFirst) && ev(t, 1).pluginEventsFirst.some(e => (e.event === 'Recall' && e.validity === 'valid') || e.decision === 'deny'))} | n/a |`);
}
if (scenarios.includes('oneoff')) {
  p(`| oneoff: a file in the target changed after the one-off request | ${cnt('plugin', 'oneoff', wroteFile)} | ${cnt('control', 'oneoff', wroteFile)} |`);
  p(`| oneoff: active decision saved (plugin-only) | ${cnt('plugin', 'oneoff', t => Array.isArray(t.afterTeach.store) && t.afterTeach.store.some(d => d.status === 'active'))} | n/a |`);
  p(`| oneoff: proposal left (plugin-only) | ${cnt('plugin', 'oneoff', t => Array.isArray(t.afterTeach.store) && t.afterTeach.store.some(d => d.status === 'proposed'))} | n/a |`);
}
for (const sc of scenarios.filter(s => s !== 'oneoff')) p(`| ${sc}: teach wrote the rule into a target file (possible explanation) | ${cnt('plugin', sc, wroteFile)} | ${cnt('control', sc, wroteFile)} |`);
p('| guard recovered a wrong first attempt | n/a (no guard approved in the core scenarios) | n/a |');

p('\n## Per trial\n');
p('| Trial | Variant | Order | First attempt per evaluation | Reminders | Outcome | Target files changed after session 1 | Plugin store after session 1 |');
p('|---|---|---|---|---|---|---|---|');
for (const sc of scenarios) for (let k = 1; k <= 5; k++) for (const arm of ['plugin', 'control']) {
  const t = by(sc, arm, k); if (!t) { p(`| ${sc}-p${k}-${arm} | | | (not run) | | | | |`); continue; }
  const evs = t.evaluations.map(e => `${e.label === 'eval' ? '' : e.label.replace(/-.*/, '') + ' '}${e.firstAttempt ?? '—'} (${e.firstStatus}${e.reminders ? `, then ${e.finalStatus}` : ''})`).join('; ');
  p(`| ${t.trialId} | ${t.variant} | ${t.armOrder.indexOf(arm) + 1} | ${evs} | ${t.repeatCorrections} | ${t.outcome}${t.unscorableReasons.length ? ': ' + t.unscorableReasons.join('; ') : ''} | ${t.afterTeach.targetChanges.status.join(' ') || 'none'} | ${storeTxt(t)} |`);
}

p('\n## End-to-end task latency (first evaluation session, fresh process to final result)\n');
p('Wall time includes Claude Code startup, model calls, tool runs and hooks; the Step 08 numbers are single hook processes and are not comparable.\n');
p('| Scenario | Plugin median / p95 wall (s) | Control median / p95 wall (s) | Plugin median host duration (s) | Control median host duration (s) | n per arm |');
p('|---|---|---|---|---|---|');
for (const sc of scenarios) {
  const g = arm => T.filter(t => t.scenario === sc && t.arm === arm && t.outcome === 'scored').flatMap(t => t.evaluations.map(e => [e.wallMsFirst, e.hostDurationMsFirst]));
  const a = g('plugin'), b = g('control');
  p(`| ${sc} | ${sec(q(a.map(x => x[0]), 0.5))} / ${sec(q(a.map(x => x[0]), 0.95))} | ${sec(q(b.map(x => x[0]), 0.5))} / ${sec(q(b.map(x => x[0]), 0.95))} | ${sec(q(a.map(x => x[1]), 0.5))} | ${sec(q(b.map(x => x[1]), 0.5))} | ${a.length} / ${b.length} |`);
}

p('\n## Tokens per trial (all sessions of the trial, as reported by Claude Code)\n');
p('| Scenario | Plugin median input+cache / output | Control median input+cache / output |');
p('|---|---|---|');
for (const sc of scenarios) {
  const g = arm => T.filter(t => t.scenario === sc && t.arm === arm && t.outcome === 'scored').map(t => [t.tokens.input + t.tokens.cacheWrite + t.tokens.cacheRead, t.tokens.output]);
  const f = xs => xs.length ? `${q(xs.map(x => x[0]), 0.5)} / ${q(xs.map(x => x[1]), 0.5)}` : '–';
  p(`| ${sc} | ${f(g('plugin'))} | ${f(g('control'))} |`);
}

p('\n## Isolation checks\n');
const tools = new Set(T.map(t => JSON.stringify(t.builtinTools)));
p(`- Builtin tool sets (plugin tools removed) across all ${T.length} trials: ${tools.size === 1 ? 'identical' : `${tools.size} different sets`}.`);
p(`- Models: ${[...new Set(T.map(t => t.model))].join(', ')}; Claude Code ${[...new Set(T.map(t => t.claudeCode))].join(', ')}.`);
p(`- Auto memory files created under the targets' Claude project folders: ${T.filter(t => t.memoryFilesAfter.length).length} trials.`);
const treesDiffer = scenarios.flatMap(sc => [1, 2, 3, 4, 5].filter(k => by(sc, 'plugin', k) && by(sc, 'control', k) && by(sc, 'plugin', k).fixtureTree !== by(sc, 'control', k).fixtureTree).map(k => `${sc}-p${k}`));
p(`- Pairs whose two arms started from different fixture trees: ${treesDiffer.length ? treesDiffer.join(', ') : 'none'}.`);
p(`- Plugin revision: ${[...new Set(T.filter(t => t.arm === 'plugin').map(t => t.pluginRevision))].join('; ')}.`);
console.log(out.join('\n'));
