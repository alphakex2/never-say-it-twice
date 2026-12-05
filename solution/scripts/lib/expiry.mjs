// Is a decision still in force in *this* checkout? Evaluated fresh every time it matters (retrieval, and right
// before a guard decision), never stored and never cached. The decision itself lives in the shared store, so two
// linked worktrees share one definition but can disagree about whether it is in force: each reads its own files.
//
// Supported now: { kind: 'json-number', file, pointer, op, value }. The rule ends once the number at `pointer` in
// `file` (relative to the checkout root) satisfies `op value`. Example: testRunnerVersion >= 2 ends the
// legacy-runner rule.
//
//   state          when                                                   effect
//   unconditional  the decision has no end condition                      guidance shown, guard enforced
//   valid          the number is readable and the end condition is false  guidance shown, guard enforced
//   expired    the number is readable and the end condition is true       guidance withheld (an expiry notice
//                                                                         names the id), guard off
//   unknown    file missing, unreadable or malformed JSON, the field      guidance withheld, guard suspended
//              missing, or its value not a finite number (a string "2",
//              null, true, an object)
//   unknown    also: an end condition this version cannot evaluate yet    guidance withheld, guard suspended
//              (a stored `date`), or a kind it does not recognise
// "Unconditional" and "cannot be evaluated" are different: a rule with an end condition we cannot check is never
// treated as if it had none.
import fs from 'node:fs';
import path from 'node:path';

const OPS = { '>=': (a, b) => a >= b, '>': (a, b) => a > b, '==': (a, b) => a === b, '<': (a, b) => a < b, '<=': (a, b) => a <= b };

// RFC 6901 JSON pointer.
export function getPointer(obj, pointer) {
  if (pointer === '') return { found: true, value: obj };
  let cur = obj;
  for (const raw of pointer.split('/').slice(1)) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, key)) return { found: false };
    cur = cur[key];
  }
  return { found: true, value: cur };
}

export function describeCondition(e) {
  if (!e) return '';
  if (e.kind === 'json-number') return `${e.file} ${e.pointer} ${e.op} ${e.value}`;
  if (e.kind === 'date') return `on ${e.on}`;
  return e.kind;
}

// Returns { state, observed?, detail, fingerprint }. `fingerprint` changes whenever the evidence changes, so a
// session can tell that a decision it already saw must be reconsidered.
export function evaluate(decision, projectDir) {
  const e = decision?.expires;
  const done = (state, detail, observed) => ({
    state, detail, ...(observed !== undefined ? { observed } : {}),
    fingerprint: `${state}:${observed === undefined ? detail : JSON.stringify(observed)}`,
  });
  if (!e) return done('unconditional', 'no end condition');
  if (e.kind === 'date') return done('unknown', `its date end condition (${String(e.on).slice(0, 10)}) is not evaluated by this version`);
  if (e.kind !== 'json-number') return done('unknown', `its end condition kind "${String(e.kind).slice(0, 40)}" is not recognised`);

  const rel = String(e.file).replace(/\\/g, '/');
  const file = path.resolve(projectDir, rel);
  const inside = path.relative(path.resolve(projectDir), file);
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return done('unknown', `${rel} is outside the checkout`);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) {
    return done('unknown', err.code === 'ENOENT' ? `${rel} is missing` : `${rel} could not be read`);
  }
  let json;
  try { json = JSON.parse(text.replace(/^﻿/, '')); } catch { return done('unknown', `${rel} is not valid JSON`); }
  const got = getPointer(json, e.pointer);
  if (!got.found) return done('unknown', `${rel} has no ${e.pointer}`);
  if (typeof got.value !== 'number' || !Number.isFinite(got.value)) {
    return done('unknown', `${rel} ${e.pointer} is ${JSON.stringify(got.value).slice(0, 40)}, not a number`);
  }
  const ended = OPS[e.op]?.(got.value, e.value);
  if (ended === undefined) return done('unknown', `unknown operator ${e.op}`);
  return ended
    ? done('expired', `${rel} ${e.pointer} is ${got.value}; the rule ended at ${e.op} ${e.value}`, got.value)
    : done('valid', `${rel} ${e.pointer} is ${got.value}; it ends at ${e.op} ${e.value}`, got.value);
}

// Guidance and guards apply only when the decision is in force here and now.
export const inForce = v => v.state === 'valid' || v.state === 'unconditional';
