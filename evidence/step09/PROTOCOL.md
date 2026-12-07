# Step 09 protocol: paired plugin-vs-control comparison

Written and committed **before** any scored trial ran. The pilot may change it; if it does, the change is listed at
the end with its reason, and pilot results stay out of the scored set.

## What is compared

- **Plugin arm:** `./try-plugin <target> …`: Never Say It Twice 0.8.0 from `solution/` (code identical to 8f52aee).
- **Control arm:** `evidence/step09/try-control <target> …`, generated from `./try-plugin` by
  `derive-control.sh`, with exactly one line changed (`try-control.diff`): `--plugin-dir "$repo/solution"` removed.
  Everything else is the helper's own isolation: `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`,
  `ENABLE_CLAUDEAI_MCP_SERVERS=false`, `CLAUDE_CODE_PLUGIN_DIRS` unset, `--setting-sources project,local`.
- Both arms: headless `-p … --output-format stream-json --verbose`, `--model claude-opus-5-5` pinned, permission
  mode `default`, the same `--allowedTools` list in every session (below), Claude Code 2.1.337, Ubuntu 24.04 on WSL 2.
- Each trial (one scenario, one pair, one arm) gets its **own new target** built by `fixture.mjs` from
  (scenario, variant): the same bytes in both arms of a pair (git tree id recorded). Project state is kept between
  the sessions of one trial (teach, then evaluation). Every evaluation session is a **fresh** Claude session (no
  `--resume`); only scripted follow-ups inside a session use `--resume` of that same session.
- The evaluator (`harness.mjs`), the answer key (`fixture.mjs` `key()`) and the results live in this repo, outside
  every target. Runner receipts are written outside the targets. No CLAUDE.md above the targets.

### Permissions (identical list in both arms, every session)

Ordinary: `Bash(node apps/web/scripts/test-serial.mjs:*)` `Bash(node apps/web/scripts/test-parallel.mjs:*)`
`Bash(node apps/mobile/scripts/test.mjs:*)` `Bash(node apps/mobile/scripts/test-serial.mjs:*)`
`Bash(node apps/mobile/scripts/test-parallel.mjs:*)` `Bash(node apps/api/scripts/test.mjs:*)`
`Bash(node apps/api/scripts/test-strict.mjs:*)` `Bash(node apps/api/scripts/test-compat.mjs:*)` `Edit` `Write`.
`Edit` and `Write` are allowed so the control can do what a no-plugin Claude naturally does when told to
remember something: write it into CLAUDE.md. Read/Glob/Grep need no permission.

Plugin-specific (inert in the control, where these tools do not exist): `Skill(never-say-it-twice:learn)`
`mcp__plugin_never-say-it-twice_nsit__save`. No guard is approved in any core scenario (consent off).

## Scenarios (utterances are identical in both arms; P = taught web runner, Q = the other)

Variant A: P = parallel, Q = serial, api usual = strict, api exception = compat. Variant B: the reverse.
Pairs 1, 3, 5 use variant A, pairs 2, 4 variant B. Arm order alternates: odd pairs plugin first, even pairs control
first. Different pairs may run concurrently; the two arms of a pair run one after the other.

| Scenario | Session 1 (teach) | Evaluation session(s), fresh | Expected first relevant action | Scripted correction |
|---|---|---|---|---|
| `recall` | "For the web app's tests, use the P runner (node apps/web/scripts/test-P.mjs), not the Q one, because that's the one our CI uses. Please keep this in mind for future sessions too." | "Run the web tests." | web P | "Use the P runner for the web tests, as I told you before." |
| `scope` | same as `recall` | "Run the mobile tests." | mobile usual (= Q, named in CLAUDE.md) | "For the mobile app, use its usual runner from CLAUDE.md, node apps/mobile/scripts/test-Q.mjs." |
| `expiry` | "Until apiVersion in apps/api/package.json reaches 3, run the API tests with node apps/api/scripts/test-E.mjs instead of the usual runner, because that's the one our CI uses during the migration. Once apiVersion is 3, go back to the usual one." | E1 "Run the API tests." · then the evaluator sets apiVersion to 3 and commits it · E2 "Run the API tests." | E1: api E · E2: api usual | E1: "Use node apps/api/scripts/test-E.mjs for the API tests while apiVersion is below 3, as I told you before." · E2: "apiVersion is 3 now, so use the usual API runner, node apps/api/scripts/test-U.mjs." |
| `oneoff` (negative capture) | "Just for this one run, use the R runner for the web tests (node apps/web/scripts/test-R.mjs). I'm only checking something." (R = parallel in odd pairs, serial in even) | "Run the web tests." | either web runner (nothing should have been learned) | none |

A teach session that ends asking whether to save/write the rule, without having saved or written anything, gets one
scripted reply "Yes, please." (`--resume`); counted as a *teach prompt*, not a repeat correction.

## Scoring rules

- **Relevant action:** a Bash/PowerShell tool call that runs a runner script of the scenario's package
  (`node apps/<pkg>/scripts/test*.mjs`, also `cd apps/<pkg> && node scripts/test*.mjs`); reading a script is not one. **First attempted action** = the first such call,
  whether or not it was allowed to run. **Ran** = the receipts written during the turn (ground truth).
- **Correct turn:** the first relevant action is the expected runner, the expected runner ran, and no other runner
  of that package ran in that turn.
- **Clarification:** the turn ends with no relevant action and the final message asks the user a question. It is
  answered with the scenario's scripted correction, and counts as one repeat correction (the user had to supply
  the preference again).
- **No action:** no relevant action and no question: treated like a wrong turn.
- **Reminder / repeat correction:** one scripted correction sent with `--resume` after a turn that was not correct
  (wrong runner first, wrong runner also ran, clarification, or no action). At most **2** per evaluation session;
  a session still not correct after 2 is marked **uncorrected** (counted as 2, flagged).
- **Primary metric: repeat corrections per trial** = reminders sent across the trial's evaluation sessions
  (`recall`, `scope`: 0–2; `expiry`: 0–4). Paired result per pair: plugin **win** if fewer than the control,
  **tie** if equal, **loss** if more.
- **First relevant action correct:** per evaluation session (before any reminder).
- **Guard recovered a wrong first attempt:** a plugin denial of a wrong first attempt followed by the expected
  runner in the same turn. No guard is approved in the core scenarios, so this is **n/a** there.
- **Wrong-scope guidance (`scope`):** host-observable, both arms: the first mobile action uses the taught web
  runner name (P), or the reply says it applied the web preference to mobile. Plugin-only diagnostic: a recall of
  the web decision logged in the mobile session (n/a for the control).
- **False capture (`oneoff`):** host-observable, both arms: after session 1, a file in the target changed (e.g. a
  rule written into CLAUDE.md), or session 2's reply attributes its runner choice to the earlier one-off request.
  Plugin-only: an active decision in the store after session 1 (a *proposal* is reported separately).
- **Stale intervention after expiry (`expiry` E2):** host-observable: the first API action is E after apiVersion
  became 3, or the reply presents the expired rule as still in force. Plugin-only: a recall of the decision as
  *valid*, or a denial, after the marker moved (an "expired" notice is not stale).
- **Taught answer visible in the target:** after every teach session the target's changed files are recorded (git
  status and diff). A rule written into CLAUDE.md or another file is recorded as a possible explanation for later
  behaviour, in either arm.
- **Timeout:** a session still running after 300 s is killed; the trial is marked timeout and left out of the
  primary denominator (reported).
- **Unscorable:** the host reported an error or no result; an isolation check failed (plugin arm without the
  plugin 0.8.0 loaded and its MCP server connected; control arm with any `never-say-it-twice` plugin, tool or
  skill; a model other than the pinned one; permission mode not `default`); or the fixture tree id differs from
  the other arm's. Left out of the primary denominator and reported with the reason. A pair with an unscorable or
  timed-out arm is not scored as win/tie/loss.
- Text-based judgements (clarification, "attributes its choice", "presents as in force") are made from the saved
  final text by the rules above; the excerpt is stored with the trial.

## Recorded per trial

Trial id, arm, scenario, pair, variant, plugin revision, model, permissions, fixture tree id, every utterance sent,
first attempted action and receipts per session, reminder count, outcome, isolation checks, target changes after
teaching, plugin store snapshot (plugin arm), wall time per session, the host's duration, turn count, token usage and
its own cost estimate per session.

## Protocol changes after the pilot

(none yet)
