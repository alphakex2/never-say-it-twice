**Their words:**

[pasted: their Step 05 instructions, about 25 lines. Proceed from e7b37ca: build scoped recall and checkout-aware expiry, demonstrated by "Run the web tests" choosing a different runner after an external marker change, with fresh isolated sessions and one decision id. (1) Verify HEAD and status, keep unrelated edits, repeat one Step 04 capture and keep its sanitized trace under a unique trial name, inspect a record and its verification data, document what text, reason, quote and fingerprints persist, where, and what forget removes. (2) One expiry condition, the numeric testRunnerVersion in apps/web/package.json (1 means the legacy guidance applies, 2 means expired); define missing file, missing field, malformed JSON and unexpected value; unknown withholds the guidance and suspends any guard; revalidate at retrieval and right before a guard decision; let linked worktrees disagree; defer date and branch-merge expiry. (3) Retrieval by project, package path and operation: "Run the web tests" surfaces the web rule before the first test call, an ambiguous "Run the tests" defers until the target resolves, context short and deduplicated per session, reconsidered when evidence changes, target CLAUDE.md untouched. (4) Host sequence via ./try-plugin with both runners available and distinct receipts, only the user request in the session: A web at version 1 expects legacy; B mobile expects no web injection; C marker to 2 outside Claude, expects default with no stale guidance or denials, explained by the same id; D missing or corrupt marker, restore 1, linked worktrees at 1 and 2, and a marker change during an open session that must not keep a stale guard active. (5) Keep recall and enforcement separate, run A–C with guard consent off, test expiry of an approved guard separately, record event, id, validity, first test command and receipt per case, and tell real host runs from unit tests. Checkpoint: tests, validation, ./check, work log, review the staged diff, commit locally, report the short SHA, an expected-versus-observed table and gaps, label anything unobserved, and stop before Step 06.]

**What I did:**

I confirmed main at e7b37ca with only .idea/ untracked, and the storage tests passed. A throwaway probe plugin showed that PreToolUse additionalContext does reach Claude, though the call it comes with still runs. I built a new fixture template outside this repo: apps/web with a default runner and a legacy runner, apps/mobile and apps/api. Every runner passes and writes its own receipt.

I added two modules:
- `expiry.mjs` evaluates the json-number condition against the current checkout on every check. It reports valid, expired, unknown (missing file, malformed JSON, missing field, not a finite number) or deferred (date, not evaluated). Nothing is cached.
- `recall.mjs` works out the package and operation from the prompt or the command, and keeps a per-session "already told" record in `sessions.json`. A decision is told again when its evidence changes.

UserPromptSubmit injects decisions for a named package and task, and PreToolUse injects deferred ones when a command reaches the package. Guards are re-evaluated right before every decision: an expired or unknown condition switches the guard off for that call. The save tool and the learn skill now take operations and an "until" end condition. After the Step 1 capture, I made forget also remove the quote's hash from prompts.json, and I wrote down what persists and what forget removes. Tests went from 24 to 33, all passing.

Real host runs, each a fresh ./try-plugin -p launch, with outcomes read outside the session (sanitized traces in evidence/step05/):
- I repeated the Step 04 capture under a unique trial name. I then captured the demo rule with its end condition, giving one advisory decision with guard consent off.
- A (marker at 1): injected before the first call, legacy runner first, web-legacy receipt.
- B (mobile): no web injection, mobile-default receipt.
- C (marker set to 2 outside Claude): an expiry notice naming the same id, default runner first, web-default receipt, 0 denies.
- D, malformed marker: the rule was withheld and Claude asked the user instead of running anything. The missing-field, string and missing-file variants were checked only from outside.
- D, restored to 1: legacy again.
- D, linked worktrees: the one at 2 ran default and main at 1 ran legacy, with the same decision.
- D, marker set to 2 during an open, resumed session: the rule was reconsidered and default ran.
- E ("Run the tests."): nothing was injected at the prompt; the rule arrived with the first web command, which was the default runner, and Claude then also ran legacy.
- Guard test, on a separate target with a guard approved outside Claude, all in one resumed session: deny at 1; allowed and recorded as guard-expired at 2; guard-suspended with a corrupt marker. After restoring 1, Claude declined on its own; when asked to attempt it, the call was denied.

I repeated A after the last code edit and it matched. No trace shows Claude reading the store or .git directly. I fixed two mistakes of my own in the trace sanitizer: escaped Windows paths had slipped through, and a regex broke later. Validation passes. ./check has the same 1 FAIL (root README still the brief) and 1 WARN (an older entry I may not edit). No helper agents were used. I committed locally.

**Files changed:**

HANDOFF.md, evidence/step05/README.md, evidence/step05/*.trace.jsonl (19 traces), solution/.claude-plugin/plugin.json, solution/README.md, solution/scripts/lib/expiry.mjs, solution/scripts/lib/recall.mjs, solution/scripts/lib/ops.mjs, solution/scripts/lib/store.mjs, solution/scripts/mcp.mjs, solution/scripts/nsit.mjs, solution/skills/learn/SKILL.md, solution/tests/learn.test.mjs, solution/tests/recall.test.mjs, this entry

**Where it stands:**

Step 05 is done and committed locally. Unverified on the host: the missing-field, string-value and missing-file markers (checked from outside and in unit tests only). Open: a deferred note can't change a command already chosen; date and branch-merge expiry are deferred; the interactive terminal path is still unwatched; and the items already open before Step 05. Stopped before Step 06.
