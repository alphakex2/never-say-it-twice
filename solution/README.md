# Never Say It Twice (plugin)

A Claude Code plugin that gives Claude a project memory. **Status: Step 03.** It has durable, project-scoped
decision storage, recall in a fresh session, and opt-in guards. Conversational capture is Step 04, and expiry
evaluation is Step 05.

## What it has now

| Part | Where | What it does |
|---|---|---|
| Hooks | `hooks/hooks.json` (found automatically; not listed in `plugin.json`, so each hook is registered once) | SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure all call `scripts/nsit.mjs` |
| `/never-say-it-twice:remember` | `skills/remember/` | Saves a decision you state, with its reason. Only you can run it; Claude can't call it on its own. |
| `never-say-it-twice:recall` | `skills/recall/` | Looks a decision up by id, or lists them all |
| `never-say-it-twice:why` | `skills/why/` | Lists active decisions and guards, each with its reason |
| Guard | PreToolUse | Blocks a Bash command only for a decision whose enforcement you consented to (`--yes`) |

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
- `events.jsonl`: diagnostics, with only `ts, event, session (8 chars), tool, source, decision, id, outcome`.
  It never stores prompt text, commands (not even the first word), output or paths. It is cut to half once
  it passes 256 KB.
- `locks/`: short-lived write locks.

The plugin never edits the project's `CLAUDE.md` and makes no network calls. Secrets (API keys, tokens,
`KEY=value` for secret-looking names, credentials in URLs, private keys) are replaced with `[redacted]` before
anything is written.

## Decision record

```json
{
  "schema": 1, "id": "d_zgjwgmom7m", "revision": 1, "status": "active",
  "text": "the rule", "reason": "why",
  "source": { "by": "user", "via": "skill:remember" },
  "scope": { "paths": ["**"] },
  "expires": null,
  "enforcement": { "consent": false },
  "createdAt": "…", "updatedAt": "…",
  "history": []
}
```

- **`id`**: stays the same across revisions.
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
node scripts/nsit.mjs show <id> | list [--all] | why | where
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
| Windows 11 | Verified with Claude Code 2.1.336. `./try-plugin` and `./check` are bash scripts and need Git Bash. |
| macOS | Unverified: no real run yet. |
| Dependencies | None beyond Node's standard library (no `node:sqlite`). |

## Tests

```bash
node --test "solution/tests/*.test.mjs"
```
