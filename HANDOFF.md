# Build handoff (for a fresh build chat)

Author notes, not part of the plugin. The challenge brief is `README.md` (it stays as-is until hand-in). The
plugin docs are `solution/README.md`.

## Where things stand (after Step 07)

- **Plugin:** `solution/`. Hooks go through `scripts/nsit.mjs`; an MCP server `scripts/mcp.mjs` (`.mcp.json`, server
  `nsit`) gives skills structured tools. Modules in `scripts/lib/`: `identity`, `store`, `redact`, `prompts`
  (quote verification by salted sentence hashes), `lessons` (failure then recovery to a proposal), `ops`,
  `expiry` (json-number end condition, evaluated per checkout, never cached), `recall` (package and operation
  targeting, per-session "already told" memory in `sessions.json`), `guard` (Bash/PowerShell command parsing,
  consent binding, verdicts).
- **Skills:** `learn` (Claude-invoked capture), `remember` and `forget` (user-only), `review` (confirm, reject,
  rescope), `why`, `recall`. None uses `Bash(node:*)` any more.
- **Storage:** one JSON file per decision, in `<repo>/.git/never-say-it-twice/` (non-git folders:
  `<folder>/.claude/never-say-it-twice/`). Statuses `active | proposed | retired`; `enforcement.mode` is
  `advisory | guard`.
- **Guards:** consent only from `nsit.mjs guard add … --yes` at the user's terminal, bound to the exact command,
  the scope and the decision revision (`enforcement.boundRevision`, `enforcement.scope`). Any later revision lets it
  lapse; `guard list` inspects, `guard revoke` / `guard clear` revoke. PreToolUse re-checks consent and expiry on
  every call, resolves Bash and PowerShell command forms (table in `solution/README.md`), denies with the decision,
  reason, evidence and alternative, and answers `ask` for opaque forms that mention the guarded script.
- **Recall:** UserPromptSubmit injects decisions for a named package and operation; a prompt with no package gets
  project-wide ones only, and package ones arrive at PreToolUse once a command reaches the package. Seen decisions
  are re-told when their evidence changes.
- **Expiry:** unconditional / valid / expired / unknown (missing file, malformed JSON, missing field, non-number,
  a stored date, an unrecognised kind). Unknown withholds guidance and suspends a guard.
- **Tests:** `node --test "solution/tests/*.test.mjs"`, 38 tests.
- **Revise (Step 07):** MCP tool `revise` changes a saved rule's text, reason or end condition in conversation
  (quote-checked, same id, history kept, guard consent lapses); the `learn` skill uses it instead of saving a second rule.
- **Evidence:** `evidence/step05/`, `evidence/step06/` and `evidence/step07/` (the six-criterion demo, its script
  and `run-trial.mjs`) hold sanitized traces of every host run and a summary
  table each.
- **Test targets:** a fixture template monorepo outside this repo, written as `<trials>/_template`, with
  `apps/web` (`testRunnerVersion: 1` in `apps/web/package.json`, the Step 05 expiry marker), `apps/api`, and
  `apps/web/scripts/test.mjs`. Its default runner exits 1; `--runner legacy` passes. Each trial copies it fresh.
  Step 05 uses `<trials>/_template5`: apps/web with `test.mjs` (default) and `test-legacy.mjs`, apps/mobile, apps/api;
  every runner passes and appends a distinct receipt under `receipts/` (gitignored).

## How to test for real

- `./try-plugin <target> -p "<one utterance>" --output-format stream-json --verbose`: a fresh launch each time.
- In `-p` mode, allow exactly what the run needs (table in `solution/README.md`), e.g.
  `--allowedTools "Skill(never-say-it-twice:learn)" "mcp__plugin_never-say-it-twice_nsit__save"`. On Windows,
  Claude usually runs commands with **PowerShell**, so allow `PowerShell(cmd:*)` as well as `Bash(cmd:*)`.
- Multi-turn: read `session_id` from the `init` line of the stream-json output and pass `--resume <id>`. The
  output also contains `try-plugin`'s banner lines, so parse only lines starting with `{`.
- Check results from outside the session (`nsit.mjs show <id> --project <target>`), not from Claude's answer.

## Lessons from real runs

- Claude Code's safety check blocks heredocs containing `{"`. Skills pass values as single-quoted flags.
- Without the skill permission, Claude fell back to reading the store file directly. The data was right, but
  it didn't go through the plugin.
- Step 04 runs (all fresh `./try-plugin -p` launches): correction captured once, with verified user attribution,
  scope `apps/web/**`, advisory; repeated in a new session it returned the same id (duplicate); a one-off request
  and a quotation saved nothing; failure then recovery proposed one inferred lesson; "yes" confirmed it (same id,
  rev 2, advisory), and in a separate trial "no" deleted it, and a rerun proposed nothing and denied nothing; why,
  rescope (same id) and `/forget` worked through the plugin. Free text with an apostrophe and double quotes reached
  the store intact through the MCP tool. No run read the store files directly.

## Agreed decisions

- Never edit the target's `CLAUDE.md`. Recall goes through scoped hook context.
- A guard needs explicit consent for the specific command and scope.
- Expiry: `json-number` is evaluated per checkout since Step 05; a stored `date` (or unknown kind) is "unknown"
  since Step 06. The demo marker is the numeric
  `testRunnerVersion` in `apps/web/package.json` (1 now, 2 ends the legacy-runner rule). Branch-merge detection is a
  possible extension.
- Every write from a session quotes the user's words, checked against hashes of what they sent. Confirming or
  rejecting a lesson needs words sent after it was proposed. Lessons are never guards.
- Root README: at hand-in, replace it with a submission README linking `solution/README.md` and the original
  brief.

## Open

- Marketplace owner is still `"Your name"` (the user will supply it).
- macOS unverified; minimum Node version not set; no license chosen.
- The interactive terminal path hasn't been watched yet (the permission prompts for `save` / `confirm` there).
- Active decisions aren't yet injected into context by scope (SessionStart gives counts only). Recall by scope,
  and expiry, are next.
- Lesson pairing is a heuristic: same program, a shared meaningful word, a different command, within 10 minutes in
  one session. An unrelated success in between doesn't break the pair.

- Step 05 runs: see `evidence/step05/README.md` (A legacy first, B mobile with no web injection, C default after
  the marker moved to 2, D unknown withheld, restored, worktrees disagreeing, mid-session reconsideration, E
  deferred, G guard expiry in one session).

- Step 06 runs: see `evidence/step06/README.md`. In `-p` mode a hook `ask` becomes a denial. Claude Code itself
  refuses compound commands that change directory unless each part is allowed. Claude often declines a guarded
  command on its own once recall shows the guard; a direct user request was needed to witness some verdicts.

## Step 07 (done)

The six-criterion demo was rehearsed on Windows headless: see `evidence/step07/README.md` (setup, exact permissions,
evidence table, demo script). Targets `<trials>/s07-main`, `s07-lesson`, `s07-clean`, `s07-unrelated`. One blocker
found and fixed: no way to revise a rule in conversation (added `revise`). Still unverified: interactive terminal,
macOS; the injected hook text isn't in Claude Code's stream (diagnostics and Claude's answers stand in for it).

## Next: Step 08

Not started. Open: the interactive terminal run (and its permission prompts for `save`, `revise`, `confirm`),
macOS, marketplace owner, minimum Node version, license, the hand-in root README (./check FAIL until then). From
Step 06: opaque forms that don't mention the script (`cmd /c npm test`) pass unseen; date and branch-merge expiry
deferred; with a package's package.json missing, that package isn't detected for recall either.
