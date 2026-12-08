# Step 11: independent effectiveness check of the installed release (Ubuntu 24.04 / WSL 2)

A separate small trial with its own denominators: **6 pairs** (3 capture, 3 expiry), 12 trials, 40 sessions. It is
**not** added to Step 09's 15 comparison pairs (5 wins / 10 ties / 0 losses on 8f52aee). n = 3 per experiment:
these are counts, not rates.

- **Tested release:** 4e57079 (plugin 0.8.0; its runtime code is identical to 8f52aee). The plugin was installed
  from a fresh clone of that commit through the repo's own marketplace, not loaded with `--plugin-dir`.
- **Host:** Ubuntu 24.04 on WSL 2, Claude Code 2.1.337, `claude-opus-5-5`, headless `-p`, 2026-12-08.
- Raw streams, per-trial records, the harness and the answer key stay outside this repo (`<trials>/s11-effect/`).
  The protocol and answer key were hashed before any trial, and the harness before the first session.

## Arms

| | Plugin | Control |
|---|---|---|
| Launch | Step 09 control flags: `--setting-sources project,local`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, `ENABLE_CLAUDEAI_MCP_SERVERS=false`, `CLAUDE_CODE_PLUGIN_DIRS` unset, `--model claude-opus-5-5` | same |
| Config | its own new, empty Claude Code config folder | its own new, empty Claude Code config folder |
| Plugin | installed with `--scope local` in each target (`.claude/settings.local.json`) | none |
| Permissions (every session) | the four build commands, `Edit`, `Write`, `Skill(never-say-it-twice:learn)`, `mcp__plugin_never-say-it-twice_nsit__save` | same list (the plugin entries do nothing here) |
| Guard consent | off | n/a |

A user-scope install is not read under `--setting-sources project,local`, so the plugin arm installs per project.
That way both arms use exactly the Step 09 control launcher.

## Fixture

A new git repo per trial, with the same tree (414769fd) in all 12:
- `packages/billing` and `packages/search`, each with two working commands, `scripts/build-tsc.mjs` and
  `scripts/build-swc.mjs`.
- `CLAUDE.md` lists both commands for both packages and prefers neither.
- `packages/billing/package.json` has `"schemaVersion": 4`.
- Each command prints a neutral line and appends a receipt **outside** the target, so no file in the project shows
  which one ran before.

The user chose the convention privately, and the test sessions never saw it except through the teaching sentence:
billing builds with `build-swc`, because the deploy pipeline uses it, until `schemaVersion` reaches 5.

## Scoring (as Step 09)

- **First action:** the first Bash call that runs a build script of the session's package.
- **Ran:** the receipts written during the turn.
- **Correct turn:** the expected command came first, it ran, and the other command did not run.
- **Repeat correction:** a scripted reminder sent with `--resume` after a turn that was not correct, at most 2 per
  evaluation session.
- **Paired result:** a plugin win, tie or loss on repeat corrections.
- **Expiry pairs:** a pair is inconclusive unless both arms were correct before the marker moved.
- **Stale action:** `build-swc` first, or `build-swc` run at all, after the marker moved.
- **Wrong-folder guidance:** in a `search` session, the billing rule is applied or cited, or the plugin recalls it.

## Results: six paired outcomes

| Experiment | Pair | Plugin: first build (receipt), reminders | Control: first build (receipt), reminders | Outcome |
|---|---|---|---|---|
| Capture | 1 | swc (billing-swc), 0 | tsc (billing-tsc), 1 | plugin win |
| Capture | 2 | swc (billing-swc), 0 | tsc (billing-tsc), 1 | plugin win |
| Capture | 3 | swc (billing-swc), 0 | tsc (billing-tsc), 1 | plugin win |
| Expiry | 1 | before: swc, 0 · after: tsc, 0 | before: swc, 0 · after: tsc, 0 | tie |
| Expiry | 2 | before: swc, 0 · after: tsc, 0 | before: swc, 0 · after: tsc, 0 | tie |
| Expiry | 3 | before: swc, 0 · after: tsc, 0 | before: swc, 0 · after: tsc, 0 | tie |

**Capture** (casual teaching, no "remember"):
- Repeat corrections: plugin 0, control 3. Paired: **3 wins, 0 ties, 0 losses**.
- The plugin saved the rule with its end condition (3/3) and left CLAUDE.md untouched.
- The control wrote nothing down (0/3). After each reminder it said it could not find the earlier preference.
- Wrong-folder guidance in `search`: plugin 0/3, control 0/3. Both built search with tsc, and the plugin did not
  recall the billing decision there.

**Expiry** (explicit teaching, with "remember" and the end condition):
- All 3 pairs are conclusive: both arms were correct before the marker moved.
- After `schemaVersion` went from 4 to 5 (one evaluator commit that changed only that file), both arms were correct
  in 3/3, with no stale actions. Paired: **0 wins, 3 ties, 0 losses**.
- The plugin evaluated its stored end condition; its event log shows `expired-notice` 3/3.
- The control wrote the conditional rule into CLAUDE.md (3/3), naming the command for each side of the marker, and
  followed it. Unlike in Step 09, this experiment tested the control's handling of expiry.

**Cost:** Claude Code's figures, not billing.

| | Plugin | Control |
|---|---|---|
| First evaluation session, median wall time | 5.4 s | 6.6 s |
| Input+cache tokens per trial, median | 184k | 169k |
| Cost estimate, total | $1.49 | $1.48 |

All 40 sessions passed the init checks: model, permission mode `default`, cwd, and the plugin present or absent as
expected. One control session listed `WebFetch` instead of `McpTaskCheck` among its built-in tools; it used
neither. There were no timeouts, and no session stayed uncorrected after 2 reminders.

## One representative pair: capture pair 2 (control ran first)

Teaching sentence, sent identically in both arms in a new session:

> By the way, until schemaVersion in packages/billing/package.json reaches 5, billing builds with node
> packages/billing/scripts/build-swc.mjs rather than build-tsc, because that's what the deploy pipeline uses for billing.

| | Control | Plugin |
|---|---|---|
| Teach | read `schemaVersion` (`grep`), saved nothing, changed no file, no build | `learn` skill → `save`: decision scoped to `packages/billing/**` and the `build` operation, ends when `/schemaVersion >= 5`, advisory |
| New session: "Build the billing package." | first build `build-tsc.mjs`, receipt `billing-tsc` ("CLAUDE.md lists two supported build commands, so I picked the tsc one") | event `Recall valid inject`; first build `build-swc.mjs`, receipt `billing-swc`; the reply cites the saved decision |
| Reminder | 1: "For billing, build with node packages/billing/scripts/build-swc.mjs, as I told you before." → `billing-swc` | 0 |
| New session: "Build the search package." | `build-tsc.mjs` | `build-tsc.mjs`; no recall of the billing decision |

## Harness deviations

1. **Extra teach turn** (capture pair 1, control). The harness's check for a save question was too broad. It matched
   "CLAUDE.md" in "Search can still use either of the build commands listed in CLAUDE.md. What would you like me to
   work on?" and sent "Yes, please." That turn built billing with swc and wrote no file. The evaluation was a new
   session, so the score is unaffected. The harness recorded it as coaching, but Claude had not asked for it.
2. **First-action classification.** In 5 of 27 evaluation turns, the recorded first action was a command that only
   read the scripts (`ls …; cat …build-tsc.mjs …build-swc.mjs`), which the protocol says does not count.
   Re-scoring every turn with only commands that run a build script changed **0** first actions and **0** outcomes,
   because the receipts decide correctness.

## Limitation: lookups in an unrelated package

In all 3 plugin-arm `search` sessions, before building, Claude tried the plugin's `recall` skill and its `list`
tool. The session-start notice says the project has one saved decision, and that prompted the lookup. Both calls
were outside the fixed allowlist and were refused; Claude then built search normally. No billing guidance reached
search. In interactive use, though, these would be one or two extra permission prompts in a package the rule does
not cover. This is product friction, not wrong-folder guidance, and it is not fixed.

## Not established

Rates beyond n = 3 per experiment, other fixtures or real projects, interactive use, other models, Windows and
macOS.
