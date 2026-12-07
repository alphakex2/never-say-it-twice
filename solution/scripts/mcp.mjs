#!/usr/bin/env node
// Never Say It Twice MCP server (stdio, newline-delimited JSON-RPC). Skills call these tools with structured
// arguments, so the user's free text (apostrophes, double quotes, $, backticks, spaces) reaches the store as data,
// never through a shell command line. Claude Code's normal permission checks apply to each tool.
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import * as ops from './lib/ops.mjs';

const str = (description) => ({ type: 'string', description });
const ID = str('Decision id, like d_abcdefghij');
const QUOTE = str('The user\'s own words that asked for this: one or more whole sentences copied exactly from their message. Checked against what they sent.');
const PATHS = { type: 'array', items: { type: 'string' }, description: 'Project-relative globs where the rule applies, e.g. ["apps/web/**"]. Omit for the whole project.' };

export const TOOLS = [
  {
    name: 'save',
    description: 'Save a lasting project decision the user stated, with its reason and where it applies. Attributed to the user only if `quote` matches their message.',
    inputSchema: {
      type: 'object',
      properties: {
        text: str('The rule, in the user\'s wording as far as possible.'),
        reason: str('Why, in the user\'s wording (often after "because").'),
        quote: QUOTE,
        paths: PATHS,
        operations: { type: 'array', items: { type: 'string', enum: ['test', 'build', 'lint', 'deploy', 'start'] }, description: 'Which tasks the rule is about, e.g. ["test"] for "web tests". Omit if it applies to everything there.' },
        expires: {
          type: 'object',
          description: 'Only if the user said when the rule ends in terms of a number in a JSON file, e.g. "until testRunnerVersion in apps/web/package.json is 2" -> {"kind":"json-number","file":"apps/web/package.json","pointer":"/testRunnerVersion","op":">=","value":2}. The rule ends once the condition is true.',
          properties: { kind: { type: 'string', enum: ['json-number'] }, file: { type: 'string' }, pointer: { type: 'string' }, op: { type: 'string', enum: ['>=', '>', '==', '<', '<='] }, value: { type: 'number' } },
          required: ['kind', 'file', 'pointer', 'op', 'value'],
        },
        origin: { type: 'string', enum: ['conversation', 'explicit'], description: '"explicit" only from the remember skill; otherwise "conversation".' },
      },
      required: ['text', 'reason', 'quote'],
    },
  },
  {
    name: 'list',
    description: 'List decisions in this project as JSON. status: active (default), proposed (inferred lessons awaiting the user), or all.',
    inputSchema: { type: 'object', properties: { status: { type: 'string', enum: ['active', 'proposed', 'all'] } } },
    readOnly: true,
  },
  {
    name: 'show',
    description: 'Show one decision as JSON, including its source (attribution), scope, status and earlier revisions.',
    inputSchema: { type: 'object', properties: { id: ID }, required: ['id'] },
    readOnly: true,
  },
  {
    name: 'why',
    description: 'Explain decisions in plain text: the rule, the reason, where it applies, advisory or guard, and who it came from. With id: one decision and its revisions.',
    inputSchema: { type: 'object', properties: { id: ID } },
    readOnly: true,
  },
  {
    name: 'rescope',
    description: 'Change where a decision applies. Keeps its id; the old scope stays in its history.',
    inputSchema: { type: 'object', properties: { id: ID, paths: PATHS, quote: QUOTE }, required: ['id', 'paths', 'quote'] },
  },
  {
    name: 'revise',
    description: 'Change the rule, reason or end condition of a saved decision when the user changes it ("change the reason on the web test rule: ..."). Keeps its id; the previous version stays in its history. Use this, not save, when a decision already exists for that rule.',
    inputSchema: {
      type: 'object',
      properties: {
        id: ID, quote: QUOTE,
        text: str('The new rule, if the user changed it.'),
        reason: str('The new reason, if the user changed it, in their wording.'),
        expires: { type: ['object', 'null'], description: 'The new end condition (same shape as in save), or null to remove it. Omit to keep it.' },
      },
      required: ['id', 'quote'],
    },
  },
  {
    name: 'confirm',
    description: 'Activate a proposed (inferred) lesson as an advisory decision. Only after the user said yes to it; quote their reply.',
    inputSchema: { type: 'object', properties: { id: ID, quote: QUOTE }, required: ['id', 'quote'] },
  },
  {
    name: 'reject',
    description: 'Discard a proposed lesson the user said no to; it will not be proposed again. Quote their reply.',
    inputSchema: { type: 'object', properties: { id: ID, quote: QUOTE }, required: ['id', 'quote'] },
  },
  {
    name: 'forget',
    description: 'Delete a decision and everything the plugin keeps about it (its revisions and diagnostics lines). Only when the user asked; quote them.',
    inputSchema: { type: 'object', properties: { id: ID, quote: QUOTE }, required: ['id', 'quote'] },
  },
];

const HANDLERS = {
  save: (ident, a) => ops.save(ident, a),
  list: (ident, a) => ops.list(ident, a),
  show: (ident, a) => ops.show(ident, a),
  why: (ident, a) => ops.why(ident, a),
  rescope: (ident, a) => ops.rescope(ident, a),
  revise: (ident, a) => ops.revise(ident, a),
  confirm: (ident, a) => ops.confirm(ident, a),
  reject: (ident, a) => ops.reject(ident, a),
  forget: (ident, a) => ops.forget(ident, a),
};

export function callTool(name, args, project) {
  const h = HANDLERS[name];
  if (!h) return { content: [{ type: 'text', text: `unknown tool ${name}` }], isError: true };
  try {
    const r = h(ops.store(project), args ?? {});
    return { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r, null, 2) }] };
  } catch (e) {
    return { content: [{ type: 'text', text: `error (${e.code ?? 'internal'}): ${e.message}` }], isError: true };
  }
}

export function handle(msg, project) {
  const { id, method, params } = msg;
  if (id === undefined) return null; // notifications need no reply
  switch (method) {
    case 'initialize':
      return { jsonrpc: '2.0', id, result: {
        protocolVersion: params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'never-say-it-twice', version: '0.7.0' },
      } };
    case 'ping': return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: TOOLS.map(({ readOnly, ...t }) => ({ ...t, annotations: { readOnlyHint: !!readOnly } })) } };
    case 'tools/call':
      return { jsonrpc: '2.0', id, result: callTool(params?.name, params?.arguments, project) };
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } };
  }
}

function serve() {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let reply;
      try { reply = handle(JSON.parse(line)); } catch { reply = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }; }
      if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) serve();
