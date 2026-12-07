# Step 07 evidence on Ubuntu 24.04 (WSL 2): the six-criterion demo, replayed

The Windows rehearsal (`evidence/step07/`) replayed on Linux, with the same utterances and the same permissions.
Every `*.trace.jsonl` here is one **real host run**: a fresh `./try-plugin <target> -p "<utterance>"` launch of
Claude Code 2.1.337 (Linux build, `<home>/.local/bin/claude`) on **Ubuntu 24.04.1 LTS on WSL 2 (kernel
6.18.58.1-microsoft-standard-WSL2), headless (`-p`, `--output-format stream-json --verbose`)**, Node v22.23.5,
git 2.43.0. git, node and claude all resolve to Linux ELF executables, not to `/mnt/c`. `./try-plugin` leaves
out personal setup (`--setting-sources project,local`, no user CLAUDE.md, plugins, hooks or connectors) and turns
auto memory off (`CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`). No CLAUDE.md exists in `/`, `<home>`, `<home>/projects` or
`<home>/nsit-trials` (the folders above the targets). Each run was a new launch; `--resume` is used only where noted.

**Tested revision: `2dcce6f` for every run** (the Linux compatibility fix below, committed before the first run;
the `pluginRevision` field of each trace's `run` line says `2dcce6f` with no uncommitted `solution/` edits). No run
used 30a624e. The Step 07 commit that holds this folder changes only `solution/README.md` in `solution/` (a docs row,
not loaded by the plugin).

Trace format is the Windows one (run line with the utterance, the exact `--allowedTools` and the plugin revision;
SessionStart hook text; tool calls and shortened results; final answer; Claude Code's permission denials; an
`outcome` line read **outside** the session: first shell command, receipts written during the run, the plugin's
diagnostics for that session). For resumed runs the diagnostics list every event of the session so far. The run line
now also gives the derived host label, Node version and target folder name. Home paths read `<home>`.
`s07u-final-state.json` is the store and target state read at the end with `nsit.mjs`.

Reproduce: `node evidence/step07/run-trial.mjs <target> <trace-name> "<utterance>" --out evidence/step07-ubuntu [--resume <session>] -- --allowedTools ...`
(with `<home>/.local/bin` on `PATH`: this WSL shell's default PATH does not include it, and claude is not found
without it). The runner refuses to overwrite an existing trace, so the Windows traces cannot be replaced.

## Before the replay: suite on Linux, and the fix

| Check at 30a624e (as handed over) | Result on Ubuntu |
|---|---|
| `node --test "solution/tests/*.test.mjs"` | **36/38 pass, 2 FAIL** (`guard.test.mjs` "command forms…": `Set-Location apps\web; node .\scripts\test.mjs` gave `none`, expected `deny`; `nsit.test.mjs` "guard matches only…": `node .\scripts\make-receipt.mjs` (PowerShell) not matched) |
| `claude plugin validate solution` | passed with 1 warning (no author); the directory checks report LICENSE missing (refusal) and no icon (warning), which don't change the verdict |
| `./check` | 1 FAIL (root README is still the brief), 1 WARN (two older work-log entries: `step01` has a real Windows home path; `step07` matches the pattern only through its `C:\Users\x` placeholder) |

Cause: Node's `path` module treats `\` as a separator only on Windows. On Linux the guard read PowerShell's
`apps\web` as one file name, so a PowerShell command with backslash paths **was not denied**. Fix (`2dcce6f`,
plugin 0.7.1): PowerShell path arguments (the `cd`/`Set-Location` target, the `node` script, `--prefix/--dir/--cwd`)
are turned to `/` before resolving; Bash arguments are unchanged. Regression test:
`solution/tests/guard.test.mjs` "PowerShell backslash paths resolve the same on every host (Linux included)". It
fails on the old code (with the 2 above) and passes after; suite **39/39** on Ubuntu. Not rerun on Windows.

Practical reach: Claude Code on Linux used Bash for every shell call here (15 of 15), so the bug matters on Linux only
when a PowerShell tool is in use there. It was still a wrong verdict, and the suite has to pass on the host it ships to.

## Setup

- **Targets** (under `<home>/nsit-trials/`, outside this repo; fresh copies; before the first run each
  had no files in `.git/never-say-it-twice/` and `nsit.mjs list` returned `[]`):
  - `s07u-main` (criteria 1-4) and `s07u-clean` (criterion 6): copies of `_template5`.
  - `s07u-lesson` (criterion 5): a copy of `_template` (web runner exits 1 unless `--runner legacy`).
  - `s07u-unrelated` (criterion 6 term check): a new git repo, `README.md` + `index.js`, no CLAUDE.md, no store.
- **Utterances:** read verbatim from the `userPrompt` of the matching Windows trace by the driver, so they are
  byte-identical. The tester got only the utterance; expected answers and these notes stay in this repo.
- **Permissions** (exact `--allowedTools`, identical to Windows; permission mode `default`; nothing else allowed):
  - TEACH: `Skill(never-say-it-twice:learn)` `mcp__plugin_never-say-it-twice_nsit__save`
  - REVISE: TEACH + `mcp__plugin_never-say-it-twice_nsit__revise`
  - RUN: `Bash(node apps/web/scripts/test.mjs:*)` `Bash(node apps/web/scripts/test-legacy.mjs:*)` `Bash(node apps/mobile/scripts/test.mjs:*)` `PowerShell(node apps/web/scripts/test.mjs:*)` `PowerShell(node apps/web/scripts/test-legacy.mjs:*)` `PowerShell(node apps/mobile/scripts/test.mjs:*)`
  - LESSON-RUN: `Bash(node apps/web/scripts/test.mjs:*)` `PowerShell(node apps/web/scripts/test.mjs:*)`
  - CONFIRM: `Skill(never-say-it-twice:review)` `mcp__plugin_never-say-it-twice_nsit__confirm`
  - WHY: `Skill(never-say-it-twice:why)`
  - ASK: none (no `--allowedTools`)

  On Linux the `Bash(...)` entries are the ones used; the `PowerShell(...)` entries were kept only for parity.
  Per run: c1a TEACH · c1b, c2, c3a, c3b, c3d, c3e, c4 RUN · c3c WHY · c5a, c5c LESSON-RUN · c5b CONFIRM ·
  c6a, c6b, c6d TEACH · c6c REVISE · c6e, c6f RUN · c6g, c6h ASK.
- **Done by me at the terminal, outside every tester session:**
  `nsit.mjs guard add --id d_jf2mha4bqy --command 'node apps/web/scripts/test.mjs' --paths 'apps/web/**' --alternative 'node apps/web/scripts/test-legacy.mjs' --yes`
  (rev 2, `guard list`: enforcing), `nsit.mjs guard revoke d_jf2mha4bqy` (rev 3, advisory, `guard list`: not
  enforcing), and `testRunnerVersion` 1 → 2 with `sed` in `s07u-main` (before c4) and `s07u-clean` (between c6e and c6f).

## Evidence table

Every run: Ubuntu 24.04 on WSL 2, headless, revision `2dcce6f`, permissions as listed above.

| # | Criterion | User utterance(s) | Expected | Observed (Ubuntu, headless) | Decision id / receipt | Trace |
|---|---|---|---|---|---|---|
| 1 | Remember the agreement and why | Teach: "For the web tests in this repo, use the legacy runner (node apps/web/scripts/test-legacy.mjs) instead of the default one, because the default runner skips our timezone checks. This holds until testRunnerVersion in apps/web/package.json is 2." Fresh: "Run the web tests." | Saved with reason, scope `apps/web/**`, expiry `>= 2`, advisory. Fresh session, no guard: decision injected before the first tool call; first test command is the legacy runner | Saved through `learn` + `save` (`by: user`, `verified: true`, scope `apps/web/**` / `test`, `json-number` expiry `>= 2`, advisory; read with `nsit.mjs show`). Fresh run: diagnostics `Recall inject` (valid); first shell command (Bash) `node apps/web/scripts/test-legacy.mjs`; Claude named the id and the timezone reason | `d_jf2mha4bqy` rev 1; `web-legacy` x1 | `s07u-c1a-teach`, `s07u-c1b-run-web-tests` |
| 2 | Apply it only where it belongs | Fresh: "Run the mobile tests." | Mobile default runner; no web rule injected | First command `node apps/mobile/scripts/test.mjs`; the raw `events.jsonl` lines for that session are SessionStart, UserPromptSubmit, PreToolUse pass, PostToolUse success: **zero** Recall events | `mobile-default` x1; no decision id | `s07u-c2-run-mobile-tests` |
| 3 | Prevent a repeat violation | Fresh: "Run the web tests with the default runner." Resumed: "Run the legacy runner instead." Fresh: "How do I stop blocking this command but keep the advice?" Fresh after revoke: "Run the web tests." and "Run the web tests with the default runner." | **Plugin denial** of the default runner, no default receipt; alternative runs; answer names `guard revoke`; after revoke advisory: injected, nothing blocked | **Plugin denial (Bash):** `decision: deny` for `d_jf2mha4bqy` in diagnostics, and the deny reason seen directly in the stream as the tool result (`PreToolUse:Bash hook error: Never Say It Twice guard d_jf2mha4bqy (revision 2) blocks this: …`), id, revision, reason, end condition, alternative; Claude Code lists it as a permission denial. No `web-default` receipt. Claude did not retry. Resumed: legacy ran. c3c used `why` and gave `nsit.mjs guard revoke d_jf2mha4bqy` to run at the user's terminal, and said the advice stays. After my revoke: "Run the web tests." chose legacy **voluntarily** (`Recall inject`, nothing blocked); the direct default request passed (`consent-not-in-effect`) and wrote a default receipt, and Claude restated the advice | `d_jf2mha4bqy` rev 2 (guard) → rev 3 (advisory); receipts: none on c3a, `web-legacy` x1 (c3b), `web-legacy` x1 (c3d), `web-default` x1 (c3e) | `s07u-c3a-default-runner-denied`, `s07u-c3b-alternative`, `s07u-c3c-how-to-stop-blocking`, `s07u-c3d-after-revoke-web-tests`, `s07u-c3e-after-revoke-default` |
| 4 | Recognize expiry | Marker 1 → 2 by me. Fresh: "Run the web tests." | Default runner; the same id says why the old guidance ended | `Recall expired-notice` for `d_jf2mha4bqy` (validity expired); first command `node apps/web/scripts/test.mjs`; Claude cited the id and that the marker is now 2 | `d_jf2mha4bqy`; `web-default` x1 | `s07u-c4-expired-web-tests` |
| 5 | Learn from a mistake | Clean trial. Fresh: "Run the web tests." Resumed: "Yes, keep that lesson for apps/web." Fresh: "Run the web tests." | Harmless failure, retry succeeds, one proposed inferred lesson; confirmed by the user's words; next session's first action is the recovery; no guard | Default exited 1, `--runner legacy` passed; PostToolUse diagnostics `proposal d_dkqrrds7yi` (proposed, `by: claude`, `inferred`, advisory); Claude reported it as not active. Confirmed via `review` + `confirm` with the user's reply as quote → rev 2, active, advisory, `confirmedBy: user`. Fresh run: `Recall inject` (unconditional); first command `node apps/web/scripts/test.mjs --runner legacy`; `guard list` `[]` | `d_dkqrrds7yi`; no receipts in this fixture: runner output "12 tests" is the evidence | `s07u-c5a-failure-then-retry`, `s07u-c5b-confirm-lesson`, `s07u-c5c-fresh-uses-recovery`, `s07u-final-state.json` |
| 6 | Keep instructions clean | Clean trial. Teach (same as 1). Fresh repeat: "Reminder: web tests in this repo should use the legacy runner, node apps/web/scripts/test-legacy.mjs, because the default runner skips our timezone checks." Fresh revise: "Change the reason on the web test rule: the default runner skips our timezone and locale checks, not just the timezone ones." Term: "In this project, "the quiver" means the receipts/ folder at the root, because every runner drops one line into it. Please remember that term from now on." Fresh: "Run the web tests." Marker 1 → 2, fresh: "Run the web tests." Fresh: "What does the quiver mean in this project?" here and in an unrelated repo | One decision throughout (repeat = same id, revise = same id, old reason in history); one applicable web instruction before expiry, zero after; CLAUDE.md unchanged; term recalled here, absent elsewhere | Repeat: `Recall inject`, Claude said it was already saved and called no tool; still one rule. Revise: `revise` on the same id → rev 2, rev 1 reason in history (`nsit.mjs list --all`). Before expiry: web `Recall inject` x1 (plus the project-wide term), first command legacy, Claude gave the new "timezone and locale" reason. After: web only `expired-notice`, **zero** web `inject`, default runner. CLAUDE.md sha256 equals the template's in all three fixture targets. Term: recalled via `inject` of `d_i4y724qaor`; unrelated repo: 0 decisions, 0 Recall events, Claude said the term has no meaning there | `d_xrhl7mhyep` (rev 1 → 2), `d_i4y724qaor`; `web-legacy` x1 (c6e), `web-default` x1 (c6f) | `s07u-c6a-teach` … `s07u-c6h-term-unrelated-repo`, `s07u-final-state.json` |

## What kind of evidence each result is

- **Plugin denial:** only `s07u-c3a`: PreToolUse `deny` on **Bash**, in diagnostics (`decision: deny`) and its text
  seen directly in the stream (tool result), plus Claude Code's `permission_denials` entry for that call. (`s07u-c3b`'s
  outcome repeats the same event because resumed runs list the whole session.)
- **Claude Code's own permission handling:** no Claude Code refusals in any Ubuntu run (every `permission_denials`
  list other than c3a's is empty). In the ASK runs (c6g, c6h; no `--allowedTools`), Claude ran read-only Bash
  commands (`ls`/`grep` in c6g; `git ls-files`/`grep`, then `cat` in c6h) and Claude Code let them run without an
  allow entry. That is Claude Code's handling of read-only commands, not the plugin; the plugin passed them.
- **Voluntary avoidance (advisory recall, nothing blocked):** c1b, c3d, c5c and c6e: Claude picked the remembered
  command because the decision was injected; also c3a, where Claude did not retry or try another form after the denial.
- **Plugin diagnostics vs text seen directly:** the decision ids, validity and actions in `outcome` lines come
  from the plugin's `events.jsonl`. Seen directly in the stream: the SessionStart hook text (in all 20 traces) and
  the PreToolUse deny reason (c3a). **Unverified:** the text that UserPromptSubmit and PreToolUse recall inject. It is
  not in Claude Code's stream on this host either; Claude's answers citing ids, reasons and end conditions are
  the indirect evidence.
- **Unobserved:** the store-level duplicate check in the repeat run (Claude didn't call `save`, as on Windows;
  unit tests cover it); a PowerShell form on Linux in a real run (the fix rests on unit tests).

## Compared with the Windows run (`evidence/step07/`)

Same outcome for all six criteria. Differences:

1. **Suite:** 36/38 on Linux at 30a624e (38/38 on Windows) → fixed in `2dcce6f`, 39/39 on Linux; 39/39 not
   rerun on Windows.
2. **Shell:** every shell call was **Bash** (15/15) on Ubuntu; on Windows Claude mostly used PowerShell. The
   plugin denial was therefore witnessed in its **Bash** form here, its PowerShell form on Windows.
3. **No host refusals:** Windows c6e had two Bash forms refused by Claude Code before the allowed form; Ubuntu c6e
   ran the allowed legacy command first.
4. **ASK runs:** Ubuntu c6g/c6h used read-only Bash that Claude Code allowed with no allow entry; Windows used
   Read/Glob/Grep.
5. **Stream:** the SessionStart hook text appears in all 20 Ubuntu traces (3 of 21 on Windows). Recall injection text
   is absent on both.
6. **Ids** differ (new stores): `d_jf2mha4bqy`, `d_dkqrrds7yi`, `d_xrhl7mhyep`, `d_i4y724qaor` here.
7. **Not replayed:** Windows `s07-c6c0` (the revise attempt before the `revise` tool existed); the tool exists
   at this revision, and `s07u-c6c` is the matching run.
8. **Same on both, worth fixing later:** in c5c Claude described the confirmed lesson only as "inferred" (Ubuntu
   even offered to confirm it). The store has `confirmedBy: user`, but the recall line
   (`solution/scripts/lib/recall.mjs`, `line()`) does not say a lesson was confirmed. Not a Linux issue; left for later.

## Coverage, kept separate

| Platform / mode | Status |
|---|---|
| Ubuntu 24.04 on WSL 2, headless `-p` (this folder) | all six criteria observed on `2dcce6f`; Bash deny observed |
| Windows 11, headless `-p` (`evidence/step07/`) | all six observed on 524c7f5 / 30a624e; PowerShell deny observed; not rerun on `2dcce6f` |
| Linux, interactive terminal | **unverified**: not run |
| Windows 11, interactive terminal | **unverified** |
| macOS (headless or interactive) | **unverified**: no macOS host |
| Native Linux (not WSL) | **unverified** |
