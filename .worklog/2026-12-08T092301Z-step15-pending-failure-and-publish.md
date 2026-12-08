**Their words:**

[pasted: instructions for one bounded privacy check before pushing, starting from local main at 8b308cb with the repo kept private: use the real 0.8.0 failure-recording path to see whether pending-failure.json keeps a synthetic canary from a command argument, start the candidate against that store and scan immediately, fix the pending-failure path if the canary survives (discarding unsafe legacy entries is acceptable), test a fresh failure and a benign failure that still yields a recovery suggestion, report residual on-disk risk if cleanup cannot write, then validate, ./check, fast-forward push to submission/main, install with the README's one-line GitHub command in a fresh config, and stop before changing visibility or submitting, about 20 lines]

**What I did:**

Reproduction:
- I fed a harmless failing command with a synthetic canary argument to the real 0.8.0 hook in a disposable project. The 0.8.0 writer kept the value in `pending-failure.json` (1 hit, field `<session>.command`).
- The 0.8.2 candidate's session start left it there. A fresh failure on 0.8.2 was stored redacted.

The fix:
- I added a failing regression test to solution/tests/legacy.test.mjs and committed it alone (78a9246).
- I fixed lessons.mjs and nsit.mjs so that unsafe entries are dropped on every read and the file is rewritten at session start, then bumped to 0.8.3 and committed (c447293). The suite passes 61/61.

Rerun on 0.8.3:
- The store had 0 hits right after session start, and a fresh failure was stored redacted.
- A benign failure followed by its recovery still produced a proposed lesson.
- With the lock held by another process, the old entry stayed on disk unused, and the next start removed it.

Publish:
- I wrote evidence/step15/README.md, ran the suite, both validations and ./check (no FAIL), confirmed the repo is private, and fast-forwarded submission main to feebc25.
- The README's one-line install in a fresh config and an interactive session gave 0.8.3 from github alphakex2/never-say-it-twice at feebc25.
- I recorded that in the README, the evidence and HANDOFF.

I deleted the canary file, the test project and the configs. No helper agents were used.

**Files changed:** solution/tests/legacy.test.mjs, solution/scripts/lib/lessons.mjs, solution/scripts/nsit.mjs, solution/.claude-plugin/plugin.json, solution/README.md, README.md, HANDOFF.md, evidence/step15/README.md, this entry.

**Where it stands:** done. The repo is still private, the submission form is untouched, and visibility is their decision.
