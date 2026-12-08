**Their words:**

[pasted: instructions for a final pre-submission test on Ubuntu/WSL 2 of two judging risks (a saved rule whose referenced script moves, and synthetic secret canaries reaching the plugin store), first on the current release and then on any fix, with a scorecard, validation, ./check and a local commit, no push, about 45 lines]

**What I did:**

I recorded HEAD and submission/main (both c4f7730) and installed the plugin from the private GitHub marketplace into a new, empty Claude Code config. It recorded commit c4f7730, plugin 0.8.0. I used new disposable repos outside the checkout, kept auto memory and personal settings out, and used one fixed permission list.

Scenario A, the referenced script moved within the same package with the marker unchanged:
- Claude found the move on its own and ran the new path, and it never tried the obsolete one.
- The plugin still presented the old path as in force. It does not check the files a rule names, so this is a limitation, not a plugin detection.
- When the user confirmed the replacement, `revise` kept the id, history, scope and end condition, with consent off.

Scenario B, two canaries generated privately at run time:
- I scanned the whole store at every stage, for exact, base64, hex and URL-encoded forms, with benign controls alongside.
- On c4f7730, when the user insisted, the opaque `.env` value was stored verbatim in a decision's `text` until forget. That is a failure.
- Every other path was clean.

The fix:
- I committed a regression test alone (a1c2d7b; it fails 2/2 on the original code).
- I then fixed `solution/scripts/lib/redact.mjs` and bumped the plugin to 0.8.1 (cabed14), with docs updated. The suite passes 56/56.
- I reran both scenarios on cabed14, installed from a local clone because it isn't pushed. B was clean at every stage, and A behaved the same as before.

Afterwards I deleted the throwaway configs, the seeded `.env` files and the canary file, and scrubbed canary prefixes from the retained traces. I wrote evidence/step12/README.md and a Step 12 note in HANDOFF.md. No helper agents were used.

**Files changed:** solution/tests/secrets.test.mjs, solution/scripts/lib/redact.mjs, solution/.claude-plugin/plugin.json, solution/README.md, README.md, HANDOFF.md, evidence/step12/README.md, this entry.

**Where it stands:** committed locally and not pushed. GitHub still has 0.8.0 (c4f7730), so the fix reaches the remote only when they push. The moved-reference gap is disclosed, not fixed.
