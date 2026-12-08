**Their words:**

[pasted: instructions to close the legacy-record privacy gap before public release, starting from main at 2851459 with the repo kept private: reproduce with a disposable 0.8.0 store and synthetic values, add a failing regression test, implement the smallest safe upgrade that sanitizes existing records (current and historical fields) before recall, list, show, why or revision, preserving ids, scope, expiry and non-sensitive content, safe to retry, withholding records that cannot be cleaned with a content-free recovery instruction, no secrets in logs or backups; verify the whole store right after upgrade and through recall, inspection, revision, restart and forget with a benign control; work log, commit, full suite, ./check, patch bump; stop before pushing, about 15 lines]

**What I did:**

The failing test:
- I wrote solution/tests/legacy.test.mjs with a record shaped like 0.8.0's output, holding a value created at test time, plus a benign record.
- All 4 tests failed on 2851459, and I committed the file alone (4d7e388).

The fix:
- I changed lib/store.mjs so every record read redacts the record's words, including each history entry.
- A changed record is rewritten by atomic rename under its lock before it is returned. Session start reads every record. No backup is written.
- A record that can't be rewritten is withheld, and doctor shows a content-free recovery step.
- I made withLock reentrant and corrected one assertion in the new test (relative paths). The corrected test still fails 4/4 on the old runtime.
- I bumped the plugin to 0.8.2, updated README.md and solution/README.md, and committed (dcc9bbd). The suite passes 60/60.

Real-host check:
- I seeded a disposable store with the real 0.8.0 runtime: the value in text, reason, quote and an earlier revision, plus a benign record.
- I installed 0.8.2 from a local clone into a fresh config.
- The store had 0 hits right after the first session start, and 0 after recall, inspection, revision, restart and forget.
- The benign record stayed byte-identical, and the value never reached Claude.

Afterwards I deleted the config, the clone, the project with its seeded .env, and the canary file. I wrote evidence/step14/README.md and a HANDOFF note. No helper agents were used.

**Files changed:** solution/tests/legacy.test.mjs, solution/scripts/lib/store.mjs, solution/scripts/lib/doctor.mjs, solution/.claude-plugin/plugin.json, solution/README.md, README.md, HANDOFF.md, evidence/step14/README.md, this entry.

**Where it stands:** verified and committed locally, not pushed, as asked. GitHub still serves 0.8.1 at 2851459 and the repo is private. They decide whether to push.
