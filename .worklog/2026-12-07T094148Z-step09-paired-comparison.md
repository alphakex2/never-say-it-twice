**Their words:**

[pasted: their Step 09 instructions, about 30 lines. Proceed from handoff HEAD b126e5e with plugin 0.8.0 at code revision 8f52aee kept fixed; read the root instructions, HANDOFF.md and the Step 08 README; verify branch, tree and that solution/ matches 8f52aee. (1) Define scoring rules before outcomes: primary metric repeat corrections per trial with a scripted follow-up correction, plus first relevant action, guard recovery, wrong scope, false capture and stale intervention after expiry; define reminder, clarification, timeout and unscorable. (2) Fair paired comparison on Ubuntu/WSL 2: plugin arm via ./try-plugin, control derived from its isolation settings minus only the plugin; same auto-memory-off, setup exclusion, model, instructions, permissions and fixture; plugin permissions recorded separately; separate clean targets; fresh sessions without --resume; evaluator and answer key outside targets. (3) Fresh choices the fixture can't reveal, counterbalanced runners, alternating arm order, check target files after teaching, identical utterances, one labelled pilot pair. (4) Five scored pairs each for recall, sibling scope and expiry, plus a one-off or quoted negative case, guard consent off. (5) Sanitized per-trial evidence, failures and ties kept, paired wins/ties/losses, latency apart from Step 08, tokens only if reliable. (6) evidence/step09/README.md with reproduction, rules, results, limits and one auditable raw pair; record any product bug. Checkpoint: suite, validation, ./check, work log, scan, commit locally, report SHA, counts, headline and gaps, leave a handoff for a fresh build chat, stop before Step 10.]

**What I did:**

- **Start:** I checked that main was at b126e5e with a clean tree, and that solution/ had the same git tree as 8f52aee. It stayed unchanged throughout.
- **Control and probe:** I generated the control launcher from ./try-plugin, removing only `--plugin-dir` (with a script and a saved diff). A one-call probe of each arm showed the same model and builtin tools; only the plugin's tools differed.
- **Protocol first:** I wrote the protocol, the fixture (two working web runners, CLAUDE.md preferring neither, receipts outside the target) and the harness. During an offline self-test I fixed the parser so reading a script doesn't count as running it. I committed all of this as 72dda00 before running any trial.
- **Pilot:** one recall pair. Both arms were correct with no reminders; the control had written the rule into CLAUDE.md. The protocol was unchanged and the pilot is kept apart.
- **Scored runs:** I ran 40 scored trials (96 sessions). There were no timeouts and no unscorable runs, and every isolation check passed.
  - Repeat corrections: plugin 0, control 5, giving 5 wins, 10 ties and 0 losses. All the wins are in expiry: the control never wrote that rule down because the teaching didn't say "remember".
  - Recall and scope tied: the control used CLAUDE.md in 10 of 10.
  - Neither arm showed wrong scope, stale use after expiry or false capture.
- **Deviations:** I logged one harness deviation (an extra "Yes, please." turn in expiry-p3-control that doesn't affect its score). I found no product bug.
- **Write-up:** I wrote the README with an auditable raw pair, the results tables and the handoff.
- **Scan:** the new evidence holds no private paths or keys.
- **Checkpoint:** suite 54/54. Validation passed with warnings, and its directory checks report LICENSE missing. ./check gave 1 FAIL (root README) and 1 WARN (two older entries).

I committed locally (a7c3d16 plus this entry). No push, no helper agents.

**Files changed:**

evidence/step09/ (PROTOCOL.md, README.md, results.md, fixture.mjs, harness.mjs, summarize.mjs, derive-control.sh, try-control, try-control.diff, pilot/, scored/, audit-pair/), HANDOFF.md, this entry

**Where it stands:**

Step 09 is done and committed locally. Still not measured: guard enforcement, a control without Edit/Write, a control that wrote an expiring rule into CLAUDE.md, real projects, interactive use, Windows at 0.8.0, macOS. ./check still FAILs on the root README. Stopped before Step 10.
