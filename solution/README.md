# Never Say It Twice (plugin)

A Claude Code plugin that gives Claude a project memory. **Status: Step 07.** It has durable, project-scoped
decision storage; it learns rules from ordinary corrections and proposes lessons from a failure followed by a
recovery (active only once you confirm them); it brings the right decision back when a request reaches the package
and task it is about; it drops a decision whose end condition is met in the current checkout; and it lets you see
who decided what, change it or its scope (same id, history kept), and forget it. Guards are opt-in: you approve one for an exact command,
scope and decision revision, and can inspect and revoke it.

## What it has now

| Part | Where | What it does |
|---|---|---|
| Hooks | `hooks/hooks.json` (found automatically; not listed in `plugin.json`, so each hook is registered once) | SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure all call `scripts/nsit.mjs` |
| MCP server `nsit` | `.mcp.json`, `scripts/mcp.mjs` | Tools `save`, `list`, `show`, `why`, `rescope`, `revise`, `confirm`, `reject`, `forget`. Skills pass your words as JSON fields, never through a shell command line. Claude Code asks before each tool as usual. |
| `never-say-it-twice:learn` | `skills/learn/` | Claude saves a rule you state in ordinary conversation ("for web tests, use X because Y"). Changing a saved rule ("change the reason on the web test rule: ...") revises it with `revise`: same id, the old version in its history. Not one-off requests, not words you quote. |
| `/never-say-it-twice:remember` | `skills/remember/` | Saves a decision you state, with its reason. Only you can run it. |
| `never-say-it-twice:review` | `skills/review/` | Shows decisions and proposed lessons; confirms or rejects a lesson after you answer; changes a decision's scope when you ask (same id). |
| `never-say-it-twice:why` | `skills/why/` | Each rule with its reason, scope, advisory or guard, and who it came from (your words, or inferred and whether you confirmed it) |
| `never-say-it-twice:recall` | `skills/recall/` | Looks a decision up by id, or lists them all |
| `/never-say-it-twice:forget` | `skills/forget/` | Deletes a decision, its revisions and the diagnostics lines naming it. Only you can run it. |
| Lessons | PostToolUseFailure, PostToolUse | A shell command fails, then a different command for the same task succeeds: one **proposed**, inferred lesson, scoped to where it ran. Never active until you confirm it; never a guard. |
| Guard | PreToolUse, `lib/guard.mjs` | Blocks a shell command (Bash or PowerShell) only while your consent is in effect for that exact command, scope and revision, and the decision's end condition holds in this checkout |

## How it decides what to keep

- **Your words, checked.** On every message, UserPromptSubmit stores salted hashes of its sentences (no text) in
  `prompts.json`. Every write from a session must quote the words of yours that asked for it, and the plugin
  checks the quote against those hashes. So a decision marked `by: user` holds words you actually typed, and
  Claude can't confirm, reject, rescope or forget anything you didn't ask for. Confirming or rejecting a lesson
  needs words you sent *after* it was proposed.
- **A nudge, not a trigger.** When a message looks like a lasting correction (a directive plus "because", "from now
  on", ...), Claude is reminded it can save it. Claude still judges: one-off requests and quotations are not saved.
- **One rule, once.** Saying the same rule again returns the existing decision (same words, or the same quoted
  sentence, or nearly the same content words for the same scope with the same negations: "use X" and "don't use
  X" are never merged).
- **Advisory by default.** `enforcement.mode` is `advisory` unless you ran `guard add ... --yes`. Inferred
  lessons and repeated failures can never turn on a guard.

## Recall: which decisions reach Claude, and when

A decision applies to a **package path** (its `scope.paths`, e.g. `apps/web/**`) and optionally to **operations**
(`scope.operations`, e.g. `["test"]`; if absent, taken from its text). Packages are folders up to two levels deep
with a `package.json`.

| When | What Claude is told |
|---|---|
| A prompt names a package and an operation ("Run the web tests") | that package's decisions, at UserPromptSubmit, before the first tool call |
| A prompt names no package ("Run the tests") | only project-wide decisions; package ones wait |
| A shell command reaches a package (`apps/web/...`, `cd apps/web`, `-w web`) | that package's decisions not yet told, at PreToolUse. The note arrives with that call, so it can't change a command already chosen |
| A decision already told in this session has new evidence (marker changed, file broken or fixed) | told again on the next prompt or tool call: in force, ended or withheld |

Each line names the decision id, scope, advisory or guard, the rule, the reason and the evidence ("in force:
apps/web/package.json /testRunnerVersion is 1; it ends at >= 2"). A session hears each decision once per state.

## Expiry (evaluated per checkout, never stored)

One kind is evaluated now: `{"kind":"json-number","file":"apps/web/package.json","pointer":"/testRunnerVersion",
"op":">=","value":2}`. The rule **ends** once the condition is true. The file is read from the current checkout at
every retrieval (prompt, tool call, `why`, `show`, `list`) and right before every guard decision. No verdict is
cached, so linked worktrees share one decision but each judges it against its own files.

| Marker | State | Advisory recall | Guard |
|---|---|---|---|
| no end condition | unconditional | told | enforced |
| number, condition false (e.g. 1) | valid | told | enforced |
| number, condition true (e.g. 2, 3) | expired | not told as guidance; an "no longer applies" notice names the id | off |
| file missing, malformed JSON, field missing, or not a finite number (`"2"`, `null`, `true`, object) | unknown | withheld, with the reason; Claude is told not to rely on it | suspended |
| a stored `date` condition, or a kind this version doesn't recognise | unknown (cannot be evaluated) | withheld, with the reason | suspended |

A rule whose end condition can't be evaluated is never treated as unconditional. Date and branch-merge evaluation
are not implemented yet; new `date` conditions can still be stored, but stay "unknown" until they are.

## Guards (opt-in)

Nothing is ever blocked unless you approve it at your own terminal:

```bash
node scripts/nsit.mjs guard add --command 'node apps/web/scripts/test.mjs' --paths 'apps/web/**'   --alternative 'node apps/web/scripts/test-legacy.mjs' --reason 'the default runner skips the timezone checks'   [--expires '{"kind":"json-number",...}'] [--id d_existing] --yes
node scripts/nsit.mjs guard list            # consent in effect or why not, validity here, enforcing now
node scripts/nsit.mjs guard revoke <id>     # the decision stays, advisory
node scripts/nsit.mjs guard clear           # revoke every guard
```

- **Bound consent.** Consent records the command, the scope and the decision revision it was given for
  (`enforcement.boundRevision`, `enforcement.scope`). Any later revision (reason, scope, text, expiry) lets it
  lapse, visibly (`enforcement.lapsed`); a different command or scope needs `guard add ... --yes` again. A record
  edited by hand to claim consent for another revision or scope is not trusted.
- **Never from Claude.** No skill or MCP tool grants consent. Failures, repeated failures and confirmed lessons stay
  advisory.
- **Checked right before deciding.** Each PreToolUse call re-reads the decision, its consent and its end
  condition in the current checkout. Expired → allowed; unknown → suspended (allowed). No verdict is cached.
- **A denial** names the decision and revision, what the command resolved to, the approved command and scope,
  the reason, the evidence that it is still in force, and the allowed alternative.

### Supported command forms (Bash and PowerShell)

| Form | Example | Result for a guard on `node apps/web/scripts/test.mjs` in `apps/web/**` |
|---|---|---|
| Direct, extra args | `node apps/web/scripts/test.mjs --reporter dot`, `& node apps\web\scripts	est.mjs` | deny |
| Change folder, then run | `cd apps/web && node scripts/test.mjs`, `Set-Location apps\web; node .\scripts	est.mjs`, shell cwd `apps/web` | deny |
| Env prefix | `CI=1 node ...`, `env CI=1 node ...` | deny |
| Package script | `npm test --prefix apps/web`, `npm test -w web`, `npm run test` in apps/web; pnpm `-C`/`--filter`, yarn `--cwd`/`workspace` | deny (the script in package.json is read) |
| Nested shell | `bash -c "..."`, `sh -c "..."`, `pwsh -Command "..."` | inner command checked |
| Same command elsewhere | `cd apps/mobile && node scripts/test.mjs`, `npm test -w mobile` | allowed |
| The alternative | `node apps/web/scripts/test-legacy.mjs`, `npm run test:legacy -w web` | allowed |
| Only mentions it | `echo "node apps/web/scripts/test.mjs"`, `git commit -m "..."`, `Write-Output '...'`, `cat apps/web/scripts/test.mjs` | allowed |
| Opaque, mentioning the script | `eval "..."`, `$(...)`, backticks, `Invoke-Expression`/`iex`, `cmd /c`, `Start-Process`, `xargs`, `node -e`, a variable as the program, `cd $HOME && ...` | `ask`: Claude Code's normal approval (in `-p` mode, a denial) |
| Opaque, not mentioning it | e.g. `cmd /c npm test` in apps/web | allowed: the guard can't see it (known gap) |

Commands that don't involve a guard get no decision from the plugin, so Claude Code's own permission rules apply.

## What it writes, and where

| Project kind | Store |
|---|---|
| Git repo (or any folder inside one) | `<repo>/.git/never-say-it-twice/`: never committed or pushed, and the working tree stays clean |
| Linked worktree | the main repo's `.git/never-say-it-twice/` (found via `.git` file → `gitdir` → `commondir`), shared by all worktrees |
| Independent clone, even with the same folder name | its own `.git`, so its own store: nothing is shared |
| Submodule | its own git dir |
| Not a git repo | `<folder>/.claude/never-say-it-twice/` |

A plain copy of a repo folder (`.git` included) copies its store too, because a copy is the same project.

Inside the store:

- `decisions/<id>.json`: one decision, its current fields and its earlier revisions.
- `decisions/<id>.forgotten`: left after `forget`, with the id and time only.
- `project.json`: a random project id, the kind and the creation time. No paths.
- `events.jsonl`: diagnostics, with only `ts, event, session (8 chars), tool, source, decision, id, outcome,
  proposal`. It never stores prompt text, commands (not even the first word), output or paths. It is cut to
  half once it passes 256 KB. `forget` removes every line naming the forgotten id.
- `prompts.json`: a random salt and, per recent message, salted SHA-256 hashes of its sentences. No text. Newest
  50 messages, at most 12 hours old.
- `pending-failure.json`: the last failed shell command per session (secrets redacted), kept 10 minutes at most,
  removed once paired with a recovery or expired.
- `rejected.json`: hashes of command pairs you rejected as lessons, so they aren't proposed again. No text.
- `sessions.json`: per session (8-character prefix), which decision ids it has been told and in which state
  (`valid:1`, `expired:2`, or `unknown:<reason>`, where the reason names the project-relative marker file). No rule
  text. 12 hours, 50 sessions.

### What persists about one decision, and what `forget` removes

| Data | Where | Removed by `forget` |
|---|---|---|
| Rule text, reason, scope, expiry, every earlier revision | `decisions/<id>.json` | yes (file deleted) |
| Your words (`source.quote`) and its salted hash (`source.quoteKey`) | `decisions/<id>.json` | yes |
| The same salted hash (one per revision made in conversation) among your recent message hashes | `prompts.json` | yes (each is dropped) |
| Other message hashes (other sentences), the salt | `prompts.json` | no: not tied to the decision; aged out after 12 h / 50 messages |
| Lines naming the id (event, validity, action) | `events.jsonl` | yes |
| "Already told" state for the id | `sessions.json` | yes |
| That the id existed, and when it was forgotten | `decisions/<id>.forgotten` | stays (no text) |
| Inferred-lesson evidence (two commands, times, count) | in the decision file | yes; a rejected pair leaves only its hash in `rejected.json` |
- `locks/`: short-lived write locks.

The plugin never edits the project's `CLAUDE.md` and makes no network calls. Secrets (API keys, tokens,
`KEY=value` for secret-looking names, credentials in URLs, private keys) are replaced with `[redacted]` before
anything is written.

## Decision record

```json
{
  "schema": 1, "id": "d_zgjwgmom7m", "revision": 1, "status": "active",
  "text": "the rule", "reason": "why",
  "source": { "by": "user", "via": "conversation", "quote": "your sentence", "verified": true, "quoteKey": "…" },
  "scope": { "paths": ["apps/web/**"] },
  "expires": null,
  "enforcement": { "consent": false, "mode": "advisory" },
  "createdAt": "…", "updatedAt": "…",
  "history": []
}
```

- **`id`**: stays the same across revisions (rescoping included).
- **`status`**: `active`, `proposed` (an inferred lesson waiting for you; never used), or `retired`.
- **`source`**: who it came from. From you: `by: user`, `via` `conversation` or `skill:remember`, your `quote`
  and `verified: true`. Inferred: `by: claude`, `via: inferred:failure-recovery`, `inferred: true`, plus
  `confirmedBy`, `confirmedAt` and `confirmQuote` once you confirm it.
- **`evidence`** (inferred lessons only): the failed and the succeeding command (secrets redacted), first and last
  seen, and a count. No output.
- **Revising**: each revision pushes the previous fields onto `history` and needs `--expect-revision N`, so two
  sessions can't overwrite each other.
- **Duplicates**: the same rule (ignoring case and spacing) for the same scope returns the existing decision.
- **`expires`** (stored now, evaluated in Step 05):
  - `{"kind":"date","on":"YYYY-MM-DD"}`, or
  - `{"kind":"json-number","file":"package.json","pointer":"/a/b","op":">=","value":3}`, where the rule ends once
    the number at that JSON pointer meets the condition.

## Why one JSON file per decision (not JSONL, not SQLite)

Measured on Node 22.16, Windows 11:

| Requirement | JSONL log | SQLite (`node:sqlite`) | File per decision (chosen) |
|---|---|---|---|
| Concurrent sessions | appends can interleave; needs a lock anyway | good (WAL, transactions) | lock per decision plus revision compare-and-swap |
| Interrupted write | torn last line, skipped on read | journal recovers | temp file then rename: the old file stays intact |
| Revisions | append more lines | history table | `history` inside the record |
| Forget | the whole log must be rewritten | **deleted text stayed in the file's bytes** in our probe (needs `secure_delete`, `VACUUM` and a WAL checkpoint) | delete one file: nothing left |
| Startup | read the whole log | about 12 ms for 300 rows | 18 ms to read 300 files |
| One package on Windows and macOS | no dependencies | `node:sqlite` prints `ExperimentalWarning` and needs Node ≥ 22.13; `better-sqlite3` is a native build | no dependencies |

The decisive trade-off is forgetting. A forgotten decision has to be gone from everything the plugin can read.
With a file per decision, that's one delete. SQLite can do it too, but only with extra settings, an experimental
module, and more to verify on two operating systems. A file write costs about 1.7 ms here, which is fine for
the handful of writes a session makes.

## Command line

```bash
node scripts/nsit.mjs remember --text 'rule' --reason 'why' [--paths 'src/**'] [--expires '{"kind":"date","on":"2027-01-31"}']
node scripts/nsit.mjs show <id> | list [--proposed | --all] | why [id] | where
node scripts/nsit.mjs confirm <id> | reject <id>
node scripts/nsit.mjs revise <id> --expect-revision N [--text …] [--reason …] [--status retired]
node scripts/nsit.mjs forget <id>
node scripts/nsit.mjs guard add --command 'node scripts/x.mjs' --reason 'why' --yes
node scripts/nsit.mjs guard clear
```

`--project DIR` picks the project; otherwise it's `$CLAUDE_PROJECT_DIR`, then the current folder. Exit codes:
0 ok, 2 invalid, 3 consent missing, 4 revision conflict, 5 not found or forgotten, 6 store busy.

## Runtime and platforms

| | |
|---|---|
| Runtime | Node.js, on `PATH` as `node`. Development runtime: Node 22.16. Minimum supported version not set yet. |
| Windows 11 | Verified headless (`-p`) with Claude Code 2.1.337 (demo runs: `evidence/step07/`); the interactive terminal is not yet verified. `./try-plugin` and `./check` are bash scripts and need Git Bash. |
| Ubuntu 24.04 on WSL 2 | Verified headless (`-p`) with Claude Code 2.1.337 on 0.7.1 (demo runs: `evidence/step07-ubuntu/`); interactive terminal and native (non-WSL) Linux not yet verified. Claude uses Bash here, so allow `Bash(...)` entries. |
| macOS | Unverified: no real run yet. |
| Dependencies | None beyond Node's standard library (no `node:sqlite`). |

## Tests

```bash
node --test "solution/tests/*.test.mjs"
```

## Permissions in headless runs (`-p`)

Interactive Claude Code asks before each tool. In `-p` mode nothing can be asked, so allow exactly what a run needs:

| Run | `--allowedTools` |
|---|---|
| Learn from a correction | `Skill(never-say-it-twice:learn)` `mcp__plugin_never-say-it-twice_nsit__save` |
| Recall while working | none: hooks inject it. Only the project commands themselves need permission |
| Confirm / reject a proposed lesson | `Skill(never-say-it-twice:review)` and `mcp__plugin_never-say-it-twice_nsit__confirm` or `__reject` |
| Change a scope | `Skill(never-say-it-twice:review)` `mcp__plugin_never-say-it-twice_nsit__rescope` |
| Change a saved rule's wording, reason or end | `Skill(never-say-it-twice:learn)` `mcp__plugin_never-say-it-twice_nsit__revise` |
| Ask why | `Skill(never-say-it-twice:why)` |
| `/never-say-it-twice:remember …`, `/never-say-it-twice:forget …` | none: you invoked the skill, and its `allowed-tools` covers its one write |

Read-only tools (`list`, `show`, `why`) are pre-allowed inside the skills that use them. Write tools in
Claude-invoked skills are not, so Claude Code asks you first.
