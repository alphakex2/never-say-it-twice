# Never Say It Twice (plugin)

A Claude Code plugin that gives Claude a project memory. **Status: Step 02 prototype.** It proves the
hook integration, a namespaced skill and an opt-in guard. Persistent memory comes in Step 03.

## What it has now

| Part | Where | What it does |
|---|---|---|
| Hooks | `hooks/hooks.json` (found automatically; not listed in `plugin.json`, so each hook is registered once) | SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure all call `scripts/nsit.mjs` |
| Skill | `skills/why/SKILL.md`, run as `/never-say-it-twice:why` | Lists the active guards and the reason for each |
| Guard | PreToolUse | Blocks a Bash command only when the person has enabled a guard for it with `--yes` |

## What it writes, and where

Everything goes inside the project it runs in, under `.claude/never-say-it-twice/`:

- `events.jsonl`: one sanitized line per hook event, with the event, tool name, first word of a Bash command,
  prompt length and outcome. It never stores prompt text, full commands or tool output.
- `guards.json`: guards the person turned on explicitly.

It doesn't change the project's `CLAUDE.md`, and it makes no network calls.

## Guards (explicit consent)

```bash
node <plugin>/scripts/nsit.mjs guard add --project <target> --command "node scripts/make-receipt.mjs" --reason "why" --yes
node <plugin>/scripts/nsit.mjs why   --project <target>
node <plugin>/scripts/nsit.mjs guard clear --project <target>
```

Without `--yes`, `guard add` refuses and changes nothing.

## Runtime and platforms

| | |
|---|---|
| Runtime | Node.js, on `PATH` as `node`. Development runtime: Node 22.16. Minimum supported version not set yet. |
| Windows 11 | Verified with Claude Code 2.1.336. `./try-plugin` and `./check` are bash scripts and need Git Bash. |
| macOS | Unverified: no real run yet. |
| Dependencies | None beyond Node's standard library. |

## Tests

```bash
node --test "solution/tests/*.test.mjs"
```
