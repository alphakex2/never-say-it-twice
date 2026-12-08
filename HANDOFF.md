# Build handoff (for a fresh build chat)

Author notes, not part of the plugin. Since Step 10 the root `README.md` is the submission README (the brief is at
dea90b7). The plugin docs are `solution/README.md`.

## Where things stand (after Step 09)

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
- **Tests:** `node --test "solution/tests/*.test.mjs"`, 54 tests (54/54 on Ubuntu/WSL 2 at 8f52aee; Windows last ran 38/38
  at 30a624e). New in Step 08: `hardening.test.mjs` (storage failures, cost, doctor) and `portability.test.mjs`.
- **Doctor (Step 08):** `nsit.mjs doctor` (`lib/doctor.mjs`): hooks seen, store readable/writable, damaged records,
  unknown expiry, revoked/lapsed guards, locks, temp files; a recovery action for each.
- **Revise (Step 07):** MCP tool `revise` changes a saved rule's text, reason or end condition in conversation
  (quote-checked, same id, history kept, guard consent lapses); the `learn` skill uses it instead of saving a second rule.
- **Evidence:** `evidence/step05/` to `evidence/step09/` (Step 09: plugin vs no-plugin control); `evidence/step07/` (the six-criterion demo, its script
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
  Claude usually runs commands with **PowerShell**, so allow `PowerShell(cmd:*)` as well as `Bash(cmd:*)`. On Linux (Ubuntu/WSL 2) Claude used Bash for every command.
- On this WSL setup `claude` lives in `~/.local/bin`, which the default shell PATH lacks: add it first. The Windows
  PATH is appended through interop (`/mnt/c/...`); check `command -v claude node git` resolve to Linux files.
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

- macOS unverified; minimum Node version not set.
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

## Step 07 on Ubuntu 24.04 / WSL 2 (done)

All six criteria replayed headless on **2dcce6f** with the same utterances and permissions: see
`evidence/step07-ubuntu/README.md` (targets `<trials>/s07u-main`, `s07u-lesson`, `s07u-clean`, `s07u-unrelated`).
Same outcome as Windows; the plugin denial was seen in its Bash form. One Linux bug found and fixed first: the guard
resolved PowerShell backslash paths with Node's `path`, which splits on `\` only on Windows, so on Linux
`Set-Location apps\web; node .\scripts\test.mjs` was not denied (2 tests failed). Fix and regression test in
2dcce6f (plugin 0.7.1). `evidence/step07/run-trial.mjs` now derives the host label, takes `--out` (Ubuntu runs go
to `evidence/step07-ubuntu/`), never overwrites a trace, and cleans home paths with boundaries (`/root`, `/home/x`,
Windows homes, `file://`). Seen on both hosts, not fixed: recall doesn't say a lesson was confirmed, so Claude called a
confirmed lesson "inferred" (c5c).

Coverage: Windows 11 headless and Ubuntu 24.04/WSL 2 headless verified; interactive terminal (either), native Linux
and macOS **unverified**.

## Step 08 on Ubuntu 24.04 / WSL 2 (done)

See `evidence/step08/README.md`. Plugin 0.8.0; final code 8f52aee.
- Confirmed lessons: recall said only "Inferred from this session" for a lesson the user had confirmed; a fresh
  session ran the default runner first and asked to confirm it again (reproduced on 4093e0f). Recall and why now share
  `origin()`: "inferred by Claude from a failed run and a successful retry; confirmed by the user on DATE" (08398d3).
- Store: damaged records skipped everywhere (show exits 7); stale-lock takeover race fixed (5/60 → 0/60 double
  winners); read-only store still recalls and guards (real EACCES as `nobody` via setpriv); forget scrubs under locks
  (fingerprint came back 25/40 → 0/40) and also drops the confirming reply's fingerprint.
- Portability (parser/hook tests): quoted paths in lessons (was `apps/**`), `cd dir\ name` in recall, guard through
  a symlinked project path. Host runs used plain paths only.
- Cost: one store read per hook, none for non-shell tools: at 10,000 decisions a Read call 90 → 24 ms, a prompt
  ~210 → ~100 ms (bench in `evidence/step08/`). An unrelated prompt still scans every decision once.
- Final replay of the affected host cases on 8f52aee: recall, mobile scoping, Bash deny, alternative, expiry, lesson
  confirm, fresh run, "still need confirmation?", and a real forget. Step 07 evidence stays attributed to 2dcce6f.

## Step 09: paired comparison on Ubuntu 24.04 / WSL 2 (done)

See `evidence/step09/README.md` (protocol in `PROTOCOL.md`, committed before any trial; tables in `results.md`).
Plugin 0.8.0, code of 8f52aee, unchanged. Control = `./try-plugin` minus `--plugin-dir` (`try-control`, derived by
script). 40 scored trials (5 pairs x recall, scope, expiry, one-off), 96 sessions, no timeouts or unscorable runs,
plus one pilot pair kept apart.
- Repeat corrections: plugin 0, control 5 over 15 comparison pairs: 5 wins / 10 ties / 0 losses, all wins in
  `expiry`. There the control never wrote the rule down (the teaching didn't say "remember") and ran the usual
  runner first; the plugin saved it with its end condition, followed it, then dropped it after the marker moved.
- `recall`/`scope` tie: with "keep this in mind", the control wrote the rule into CLAUDE.md 10/10; the plugin kept
  CLAUDE.md untouched 15/15. No wrong scope, no stale use after expiry, no false capture of a one-off, either arm.
- Cost: first evaluation session 0.2-1.1 s slower end to end (median) with the plugin; 4-30% more input+cache tokens per trial.
- No product bug found. Harness deviation logged (one extra "Yes, please." turn in expiry-p3-control).

## How to resume in a fresh build chat

Read `CLAUDE.md` (work log rules), this file, then `evidence/step09/README.md`. Build in `solution/` with plain
`claude` in this repo; try with `./try-plugin <folder>`; check with `node --test "solution/tests/*.test.mjs"`,
`claude plugin validate solution`, `./check` (known: WARN two older work-log entries, which must not be edited). Trial targets live outside the repo (`~/nsit-trials`). Commits stay local.

## Step 10: release candidate (done)

See `evidence/step10/README.md`. Release commit 18d3d73: submission README, MIT `LICENSE`, marketplace owner and
plugin author "Kennedy Mutua", repository `alphakex2/never-say-it-twice`, empty `network.hosts`. Runtime code
unchanged from 8f52aee (still 0.8.0), so Step 09 stays attributed to 8f52aee.
- Installed through the repo marketplace from a fresh clone into an empty `CLAUDE_CONFIG_DIR`: plugin, 6 skills,
  `nsit` MCP server and hooks found; teach, web recall, mobile scope, guard deny, revoke keeps advice, expiry all
  passed; disable/enable/uninstall checked; documented `rm -rf` data removal checked. Remote GitHub install unverified.
- Interactive TTY (tmux-driven, not watched by a person, `--permission-mode default`): only `save` prompts when
  teaching (`learn` loads without a prompt); `recall` skill prompts; denial shows in the UI.
- Gap left: the denial names `nsit.mjs guard revoke <id>` without the installed path.
- `./check`: no FAIL; WARN on two older log entries (step01 has a real Windows user-folder name in a path; step07's
  `C:\Users\x` is a placeholder). Not edited (work-log rules); owner decides before publishing.

## Still open after Step 10

Open: an approved-guard (enforcement) comparison; a control without Edit/Write; a control that wrote
an expiring rule into CLAUDE.md; more pairs and a real project; an interactive run watched by a person (the permission
prompts for `revise` and `confirm` not yet seen), macOS, rerunning the suite and the demo on Windows at 0.8.0, real host
runs with spaces/symlinks/worktrees, an index if stores grow past a few thousand decisions, minimum Node version, plugin icon (directory only), the
full path in the guard denial's revoke hint. From Step 06: opaque forms that
don't mention the script (`cmd /c npm test`) pass unseen; date and branch-merge expiry deferred; with a package's
package.json missing, that package isn't detected for recall either.

## Step 12: pre-submission risks (done)

See `evidence/step12/README.md`. Tested c4f7730 (0.8.0, installed from the private GitHub marketplace) and the fix
cabed14 (0.8.1, installed from a local clone; not pushed). Secret: an opaque `.env` value the user insisted on was
stored verbatim by `revise` on 0.8.0; fixed in `lib/redact.mjs` (secret-sounding name segments, bare opaque values),
regression `tests/secrets.test.mjs` (fails at a1c2d7b, passes at cabed14). Moved script: Claude found the move itself;
the plugin does not check files a rule names (disclosed limitation; a recall-time existence check is the next step).

## Step 13: 0.8.1 published privately and installed from GitHub (done)

See `evidence/step13/README.md`. Pushed 6dd0b8d (fast-forward from c4f7730; repo still private). The README's
`/plugin install` line installed 0.8.1 at 6dd0b8d in a fresh config. A rerun of the signing-key canary against that
copy found 0 store hits at every stage. Upgrade: records written by 0.8.0 are not re-redacted, and are still recalled
and shown; `forget` is the cleanup (documented). Runtime commit tested: cabed14.

## Step 14: legacy records cleaned on read (0.8.2, local only)

See `evidence/step14/README.md`. Failing test 4d7e388; fix dcc9bbd. Every record read redacts its words, including
history, and rewrites the file atomically under its lock before anything sees it. A record that can't be rewritten
is withheld, with a content-free recovery step. Real 0.8.0-seeded store: 0 hits right after the first 0.8.2 session
start and at every later stage; the benign record was byte-identical. Not pushed; GitHub still serves 0.8.1.

## Step 15: legacy pending failure (0.8.3, published privately)

See `evidence/step15/README.md`. 0.8.0 kept a bare opaque command argument in `pending-failure.json`, and 0.8.2 left
it there. 0.8.3 (c447293) drops unsafe entries on every read and at session start. If the store can't be written, the
entry stays on disk unused until the next write. Pushed feebc25; the README install gave 0.8.3 from feebc25.
