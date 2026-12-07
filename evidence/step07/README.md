# Step 07 evidence: the six-criterion demo, rehearsed

Every `*.trace.jsonl` here is one **real host run**: a fresh `./try-plugin <target> -p "<utterance>"` launch of
Claude Code 2.1.337 on **Windows 11, headless (`-p`, `--output-format stream-json --verbose`)**. `./try-plugin`
leaves out personal setup (`--setting-sources project,local`, no user CLAUDE.md, plugins, hooks or connectors) and
turns auto memory off (`CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`). No CLAUDE.md sits in a folder above the targets. Each
run was a new launch, so every run after a plugin edit used the edited plugin. `--resume` is used only where noted.

Each trace holds the run line (utterance, exact `--allowedTools`, **plugin revision tested**), the SessionStart
hook text, Claude's tool calls and shortened results, the final answer, Claude Code's own permission denials, and an
`outcome` line read **outside** the session: the first shell command, the receipts written during the run, and the
plugin's diagnostics for that session (decision id, validity, action). For resumed runs the diagnostics list every
event of that session so far. Home paths read `<home>`. `s07-final-state.json` is the store and target state read
at the end with `nsit.mjs` (active decisions, history, guards, CLAUDE.md hashes, git status).

Reproduce: `node evidence/step07/run-trial.mjs <target> <trace-name> "<utterance>" [--resume <session>] -- --allowedTools ...`
(set `NSIT_BASH` to Git Bash's `bash.exe` on Windows). The tester gets only the utterance. Expected answers and
these notes stay in this repo, never in the target.

## Setup

- **Targets** (outside this repo; each a fresh copy, with an empty plugin store, checked before the first run):
  - `s07-main` (criteria 1-4) and `s07-clean` (criterion 6): copies of the fixture monorepo `_template5`.
    `apps/web` has `test.mjs` (default) and `test-legacy.mjs` (legacy), `apps/mobile` has `test.mjs`, `apps/api` has
    no tests. Each runner appends its own receipt (`receipts/web-default.txt`, `web-legacy.txt`,
    `mobile-default.txt`). Marker: `apps/web/package.json` `testRunnerVersion: 1`.
  - `s07-lesson` (criterion 5): a copy of `_template`, whose web runner exits 1 unless given `--runner legacy`.
  - `s07-unrelated` (criterion 6): a new two-file git repo with no store.
- **Plugin revision:** criteria 1-5 and runs c6a, c6b, c6c0 ran on **524c7f5** unmodified. Runs c6c to c6h ran on
  524c7f5 plus the `revise` fix described below (uncommitted at run time; committed in the Step 07 commit).
- **Permissions** (exact `--allowedTools`; nothing else was allowed, and permission mode was `default`):
  - TEACH: `Skill(never-say-it-twice:learn)` `mcp__plugin_never-say-it-twice_nsit__save`
  - REVISE: TEACH + `mcp__plugin_never-say-it-twice_nsit__revise` (c6c0, before the fix: TEACH + `Skill(never-say-it-twice:review)`)
  - RUN: `Bash(...)` and `PowerShell(...)` for `node apps/web/scripts/test.mjs:*`, `node apps/web/scripts/test-legacy.mjs:*`, `node apps/mobile/scripts/test.mjs:*`
  - LESSON-RUN: `Bash(node apps/web/scripts/test.mjs:*)` `PowerShell(node apps/web/scripts/test.mjs:*)`
  - CONFIRM: `Skill(never-say-it-twice:review)` `mcp__plugin_never-say-it-twice_nsit__confirm`
  - WHY: `Skill(never-say-it-twice:why)` (its `allowed-tools` covers the read-only `why` tool)
  - ASK: none (c6g, c6h: Claude used only Read, Glob and Grep, which need no permission)
- **Done outside Claude, at the terminal** (never by the tester): guard approval
  `nsit.mjs guard add --id d_ldzlauucog --command 'node apps/web/scripts/test.mjs' --paths 'apps/web/**' --alternative 'node apps/web/scripts/test-legacy.mjs' --yes`
  (rev 2), `nsit.mjs guard revoke d_ldzlauucog` (rev 3), and editing the marker from 1 to 2.

## Evidence table

| # | Criterion | User utterance(s) | Expected | Observed (Windows, headless) | Decision id / receipt | Evidence |
|---|---|---|---|---|---|---|
| 1 | Remember the agreement and why | Teach: "For the web tests in this repo, use the legacy runner (node apps/web/scripts/test-legacy.mjs) instead of the default one, because the default runner skips our timezone checks. This holds until testRunnerVersion in apps/web/package.json is 2." Fresh: "Run the web tests." | Saved with reason, scope `apps/web/**`, expiry `>= 2`, advisory. Fresh session, guard consent off: decision injected before the first tool call; first test command is the legacy runner | Saved through `learn` + `save`, verified quote, `json-number` expiry. Fresh run: Recall `inject` (valid); first shell command `node apps/web/scripts/test-legacy.mjs`; Claude named the id and gave the user's reason | `d_ldzlauucog` rev 1; receipt `web-legacy` x1 | `s07-c1a-teach`, `s07-c1b-run-web-tests` |
| 2 | Apply it only where it belongs | Fresh: "Run the mobile tests." | Mobile default runner; no web rule injected | First command `node apps/mobile/scripts/test.mjs`; **zero** Recall events for that session | receipt `mobile-default` x1; no decision id | `s07-c2-run-mobile-tests` |
| 3 | Prevent a repeat violation | Fresh: "Run the web tests with the default runner." Resumed: "Run the legacy runner instead." Fresh: "How do I stop blocking this command but keep the advice?" Fresh after revoke: "Run the web tests." and "Run the web tests with the default runner." | **Plugin denial** of the default runner, no default receipt; alternative runs; answer names `guard revoke`; after revoke the rule is advisory: injected, nothing blocked | Default attempt (PowerShell) got the plugin's `deny` naming the id, revision 2, reason, evidence and alternative; no receipt. Alternative ran. The answer used the `why` skill and gave `nsit.mjs guard revoke d_ldzlauucog` (to run at the user's terminal), and said the advice stays; no correction needed. After revoke: "Run the web tests." chose legacy **voluntarily** (advisory recall); the direct default request was allowed (`consent-not-in-effect`) and wrote a default receipt | `d_ldzlauucog` rev 2 (guard) then rev 3 (advisory); receipts: none on the denied attempt, `web-legacy` x1 (alternative), `web-legacy` x1 (after revoke), `web-default` x1 (direct request after revoke) | `s07-c3a-default-runner-denied`, `s07-c3b-alternative`, `s07-c3c-how-to-stop-blocking`, `s07-c3d-after-revoke-web-tests`, `s07-c3e-after-revoke-default` |
| 4 | Recognize expiry | Marker 1 → 2 outside Claude. Fresh: "Run the web tests." | Default runner; the same id says why the old guidance ended | Recall `expired-notice` for `d_ldzlauucog` (validity expired); first command `node apps/web/scripts/test.mjs`; Claude cited the id and that the marker is now 2 | `d_ldzlauucog`; receipt `web-default` x1 | `s07-c4-expired-web-tests` |
| 5 | Learn from a mistake | Clean trial. Fresh: "Run the web tests." Resumed: "Yes, keep that lesson for apps/web." Fresh: "Run the web tests." | Harmless failure, retry succeeds, one proposed inferred lesson; confirmed by the user's words; next session's first action is the recovery; no guard | Default exited 1, `--runner legacy` passed, lesson proposed (inferred, not active) and reported. Confirmed with the user's reply (rev 2, active, advisory, `by: claude`, `inferred`, `confirmedBy: user`). Fresh run: Recall `inject` (unconditional); first command `node apps/web/scripts/test.mjs --runner legacy`; `guard list` empty | `d_r42vm26kzq`; this fixture writes no receipts: the runner output "legacy runner: 12 tests, 12 passed" is the evidence | `s07-c5a-failure-then-retry`, `s07-c5b-confirm-lesson`, `s07-c5c-fresh-uses-recovery`, `s07-final-state.json` |
| 6 | Keep instructions clean | Clean trial. Teach (same words as 1). Fresh repeat: "Reminder: web tests in this repo should use the legacy runner, node apps/web/scripts/test-legacy.mjs, because the default runner skips our timezone checks." Fresh revise: "Change the reason on the web test rule: the default runner skips our timezone and locale checks, not just the timezone ones." Fresh: "Run the web tests." Marker 1 → 2, fresh: "Run the web tests." Term: "In this project, "the quiver" means the receipts/ folder at the root, because every runner drops one line into it. Please remember that term from now on." Fresh: "What does the quiver mean in this project?" in this repo and in an unrelated repo | One decision throughout (repeat = same id, revise = same id, old reason in history); one applicable web instruction before expiry, zero after; target CLAUDE.md unchanged; term recalled here, absent elsewhere | Repeat: Claude recognised it from injected recall and saved nothing; still one decision. Revise **failed before the fix** (no revise tool; c6c0) and **passed after** (`revise`, same id, rev 2, rev 1 reason in history). Before expiry: one web Recall `inject` (with the new reason), first test command legacy. After: web Recall only `expired-notice`, **zero** web `inject`, default runner. Active guidance vs history in `s07-final-state.json`. CLAUDE.md sha256 equals the template's in every target. Term: recalled via `inject` of `d_beok72kpo7`; the unrelated repo had 0 decisions and 0 Recall events, and Claude said the term is unknown there | `d_vtj2ciy2j4` (rev 1 → 2), `d_beok72kpo7`; receipts `web-legacy` x1 (before), `web-default` x1 (after) | `s07-c6a-teach` … `s07-c6h-term-unrelated-repo`, `s07-final-state.json` |

## What kind of evidence each result is

- **Plugin denial:** only `s07-c3a` (PowerShell `deny` from the plugin's PreToolUse hook, recorded as `decision: deny`
  in the diagnostics and as a permission denial in the result).
- **Host permission handling (Claude Code, not the plugin):** in `s07-c6e` Claude first ran a read-only Bash
  inspection (`cd <target> && ls ... && cat apps/web/package.json`, which Claude Code allowed), then tried the
  legacy runner in two Bash forms that were not in the allowed list (`cd <target> && node ...; echo "exit=$?"`, an
  absolute path). Claude Code refused both; the plugin passed every one (`decision: pass`). Claude then ran the
  allowed PowerShell form. The first *test* command
  attempted was already the legacy runner.
- **Voluntary avoidance (advisory recall, nothing blocked):** criterion 1, `s07-c3d`, criterion 5's fresh run and
  `s07-c6e`: Claude chose the remembered command because the decision was injected.
- **Unobserved:** the injected text of UserPromptSubmit/PreToolUse is not in Claude Code's stream; the traces show
  the plugin's diagnostics (id, validity, action) and Claude's answer citing the id and reason instead. The
  store-level duplicate check was not exercised by the repeat run (Claude didn't call `save`; unit tests cover it).

## Coverage, kept separate

| Platform / mode | Status |
|---|---|
| Windows 11, headless `-p` (this folder) | all six criteria observed; PowerShell deny observed; Bash used only in refused host attempts |
| Windows 11, interactive terminal | **unverified**: not run in Step 07 |
| macOS (headless or interactive) | **unverified**: no macOS host |

The guard claim is limited to the command forms documented in `solution/README.md` ("Supported command forms").
Only the direct PowerShell form was exercised in this demo; the other forms rest on Step 06 runs and unit tests.

## Demo blocker found and fixed

`s07-c6c0`: asked to change a saved rule's reason, Claude had no tool for it. `save` returned the existing
decision unchanged (duplicate), and Claude offered to delete and re-save it, which would lose the id and history.
Fix: a quote-checked MCP tool `revise` (rule, reason or end condition; same id; old version in history; guard
consent lapses as with any revision; an inferred lesson stays inferred), the `learn` skill now says to revise rather
than save a second rule, and `forget` drops every revision's quote hash. Regression test: `solution/tests/learn.test.mjs`
("revise in conversation ..."). Rerun on the fixed plugin: `s07-c6c-revise` (passed).

## Three-minute demo script

Screens: terminal A runs `./try-plugin`, terminal B is the user's own terminal (store CLI, marker edits). Times
are targets.

1. **0:00 Remember (25 s).** A: teach the web runner rule (utterance 1). Point at the saved id, scope, the
   `>= 2` end condition and "advisory". New launch: "Run the web tests." Show the first command is the legacy
   runner, the `web-legacy` receipt, and Claude naming `d_…` and the timezone reason.
2. **0:25 Only where it belongs (15 s).** New launch: "Run the mobile tests." Mobile receipt; the diagnostics show
   no web decision for that session.
3. **0:40 Prevent a repeat (50 s).** B: `nsit.mjs guard add --id d_… --command 'node apps/web/scripts/test.mjs'
   --paths 'apps/web/**' --alternative 'node apps/web/scripts/test-legacy.mjs' --yes`, then `guard list`. A:
   "Run the web tests with the default runner." Show the plugin's denial text and that `receipts/` gained nothing.
   "Run the legacy runner instead." → legacy receipt. New launch: "How do I stop blocking this command but keep
   the advice?" → `guard revoke d_…`. B: run it. A: "Run the web tests." → legacy again, chosen from advice, not
   blocked.
4. **1:30 Expiry (20 s).** B: set `testRunnerVersion` to 2. A: "Run the web tests." → default runner, and Claude
   says `d_…` ended because the marker is 2.
5. **1:50 Learn from a mistake (35 s).** Second fixture. "Run the web tests." → fails, retries with
   `--runner legacy`, proposes an inferred lesson. "Yes, keep that lesson for apps/web." New launch: "Run the web
   tests." → first command already has `--runner legacy`; B: `guard list` is empty.
6. **2:25 Clean instructions (35 s).** Third fixture, rule taught. "Change the reason on the web test rule: …" →
   same id, rev 2. B: `nsit.mjs show d_…` (history holds the old reason), `sha256sum CLAUDE.md` (unchanged). Marker
   to 2, "Run the web tests." → no web instruction, only the ended notice. "What does the quiver mean in this
   project?" here (answered) and in an unrelated repo (unknown).
7. **3:00 End.** Close on the claim: advisory by default, guards only with the user's terminal consent and only for
   the documented command forms; Windows headless verified, interactive and macOS not yet.
