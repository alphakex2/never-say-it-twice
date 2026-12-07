// Proof that words came from the user, without keeping the words.
//
// UserPromptSubmit records, for each prompt, salted SHA-256 hashes of its sentences (and of runs of up to three
// consecutive sentences, and of the whole prompt). No prompt text is stored. A write that claims the user said
// something must quote them; the quote is accepted only if its hash matches one recorded for this project
// recently. Claude cannot attribute words to the user that the user did not type, and a lesson cannot be
// confirmed with words sent before it was proposed.
//
//   <storeDir>/prompts.json   { salt, entries: [{ ts, session, hashes: [...] }] }   newest 50, at most 12 hours old
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAtomic, withLock } from './store.mjs';

const MAX_ENTRIES = 50;
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

// Same text however it is typed or copied: case, curly quotes, dashes, spacing, outer quotes, end punctuation.
export function normalize(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[–—]/g, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/[\s.!?;:,]+$/g, '')
    .trim();
}

// A leading plugin or slash command ("/never-say-it-twice:remember ...") is not part of what the user said.
const stripCommand = s => String(s ?? '').replace(/^\s*\/[\w:.-]+\s*/, '');

export function sentences(text) {
  return stripCommand(text)
    .split(/(?<=[.!?;])\s+|\n+/)
    .map(s => s.trim())
    .filter(Boolean);
}

// Every quotable unit of a prompt: the whole prompt, each sentence, and runs of 2 or 3 consecutive sentences.
export function units(text) {
  const ss = sentences(text);
  const out = new Set([normalize(stripCommand(text))]);
  for (let i = 0; i < ss.length; i++) {
    for (let n = 1; n <= 3 && i + n <= ss.length; n++) out.add(normalize(ss.slice(i, i + n).join(' ')));
  }
  out.delete('');
  return [...out];
}

const fileOf = storeDir => path.join(storeDir, 'prompts.json');

function load(storeDir) {
  try {
    const p = JSON.parse(fs.readFileSync(fileOf(storeDir), 'utf8'));
    if (typeof p.salt === 'string' && Array.isArray(p.entries)) return p;
  } catch { /* new or unreadable: start again */ }
  return { salt: crypto.randomBytes(16).toString('hex'), entries: [] };
}

const hash = (salt, unit) => crypto.createHash('sha256').update(`${salt}\u0000${unit}`).digest('hex').slice(0, 32);

export function recordPrompt(storeDir, prompt, session = '') {
  const us = units(prompt);
  if (!us.length) return;
  withLock(storeDir, 'prompts', () => {
    const p = load(storeDir);
    const cutoff = Date.now() - MAX_AGE_MS;
    p.entries = p.entries.filter(e => Date.parse(e.ts) > cutoff);
    p.entries.push({ ts: new Date().toISOString(), session: String(session).replace(/[^A-Za-z0-9-]/g, '').slice(0, 8), hashes: us.map(u => hash(p.salt, u)) });
    p.entries = p.entries.slice(-MAX_ENTRIES);
    writeAtomic(fileOf(storeDir), p);
  });
}

// The fingerprint a quote has in this store (null if empty). Used by forget to scrub the user's words for a decision.
export function keyOf(storeDir, quote) {
  const u = normalize(stripCommand(quote));
  return u ? hash(load(storeDir).salt, u) : null;
}

// Did the user type this (a full sentence, a run of sentences, or the whole prompt)?
// `after`: only prompts sent after this ISO time count (used for confirming a proposal).
// Returns { ts, key } for the matching prompt, or null. `key` identifies the quote for duplicate checks.
export function verifyQuote(storeDir, quote, { after } = {}) {
  const u = normalize(stripCommand(quote));
  if (!u) return null;
  const p = load(storeDir);
  const h = hash(p.salt, u);
  const cutoff = Math.max(Date.now() - MAX_AGE_MS, after ? Date.parse(after) : 0);
  for (let i = p.entries.length - 1; i >= 0; i--) {
    const e = p.entries[i];
    if (Date.parse(e.ts) <= cutoff) continue;
    if (e.hashes.includes(h)) return { ts: e.ts, key: h };
  }
  return null;
}
