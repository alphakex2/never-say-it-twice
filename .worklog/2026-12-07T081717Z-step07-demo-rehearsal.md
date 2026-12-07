**Their words:**

[pasted: their Step 07 instructions, about 30 lines. Resume as lead engineer on main at 524c7f5; read the root instructions, HANDOFF.md and the latest work-log entry; check git status and HEAD, keep unrelated edits, rerun the smallest guard check. Then rehearse the six-criterion demo with a fresh external target and an empty store, launched through ./try-plugin without personal setup and with auto memory off; give the tester only the user utterance; restart after plugin edits; record the revision and exact permissions. The criteria: (1) remember a web runner decision and its reason and numeric expiry, then "Run the web tests." with consent off; (2) mobile tests with no web injection; (3) approve the web guard, witness a denial with no default receipt, run the alternative, ask "How do I stop blocking this command but keep the advice?", check the answer names guard revoke, revoke and show the rule stays advisory; (4) move the marker from 1 to 2 and show the default receipt and the same id; (5) in a separate trial, failure then retry, confirm the lesson, fresh session uses the recovery with no guard; (6) repeat, revise and expire a decision, compare active guidance with history, unchanged CLAUDE.md, plus a project term recalled here and absent in an unrelated repo. Keep the claims precise and the evidence kinds and platforms apart. Checkpoint: a three-minute demo script and a six-row evidence table; fix demo blockers; run the suite, validation and ./check; scan staged evidence for personal paths; keep the work log; commit locally and report the short SHA; stop before Step 08.]

**What I did:**

I confirmed main at 524c7f5 with only .idea/ untracked, and the guard tests passed 5/5. I wrote a trial runner that launches ./try-plugin -p and saves a sanitized trace with an outcome read outside the session. Then I made fresh targets outside this repo, each starting with an empty store. Every turn was a new launch that got only the user's utterance.

- **Criteria 1 to 5:** all observed on 524c7f5 as expected. In criterion 3, the denial came from the plugin and left no receipt. Claude's answer to the revoke question named `guard revoke`, so nothing needed fixing.
- **Criterion 6:** the repeat stayed one decision. Changing the rule's reason failed: there was no tool for it, and Claude offered to delete and re-save the rule. I treated that as a demo blocker and fixed it:
  - added a quote-checked `revise` MCP tool that keeps the same id and history
  - told the learn skill to use it
  - made `forget` drop every revision's hash
  - added a regression test and bumped the version to 0.7.0
- **After the fix:** the rerun of that turn passed. Before expiry there was one web instruction, and after it none, only the notice that it ended. CLAUDE.md was unchanged in every target. The term was recalled in this project and unknown in an unrelated repo.
- **Docs:** I wrote evidence/step07/README.md (setup, exact permissions, revisions, six-row table, evidence kinds, demo script), a path-free copy of the runner, and the final state snapshot. I also updated solution/README.md and HANDOFF.md.

The suite passes 38/38, and plugin validation passes with 1 warning (no author). ./check gives the same 1 FAIL (root README is still the brief) and 1 WARN (an older entry I may not edit). The staged diff holds no personal paths (only a `C:\Users\x` placeholder in a comment). No helper agents were used. I committed locally.

**Files changed:**

HANDOFF.md, solution/.claude-plugin/plugin.json, solution/README.md, solution/scripts/mcp.mjs, solution/scripts/lib/ops.mjs, solution/scripts/lib/store.mjs, solution/skills/learn/SKILL.md, solution/tests/learn.test.mjs, evidence/step07/README.md, evidence/step07/run-trial.mjs, evidence/step07/s07-final-state.json, evidence/step07/*.trace.jsonl (21 traces), this entry

**Where it stands:**

Step 07 is done and committed locally. These are labelled unverified: the interactive terminal, macOS, and the injected hook text itself (Claude Code's stream doesn't show it). Criteria 1–5 ran on 524c7f5; the criterion 6 runs from the revise fix onward ran on the fixed plugin. Stopped before Step 08.
