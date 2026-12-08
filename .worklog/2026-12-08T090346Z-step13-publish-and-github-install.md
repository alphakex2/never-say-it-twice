**Their words:**

[pasted: instructions to publish the tested 0.8.1 fix to the existing private submission repo by fast-forward, install it from GitHub with the README command in a clean config, rerun the signing-key canary case with a benign control, check whether records written by 0.8.0 change on upgrade, update the release docs, commit, run ./check, push again, keep the repo private and stop before the submission form, about 30 lines]

**What I did:**

Publish:
- I verified the state first. The branch was main, local HEAD 6dd0b8d with cabed14 in it, and submission/main c4f7730. The remote points to alphakex2/never-say-it-twice and GitHub reported it private.
- I ran the checks: tests 56/56, plugin and marketplace validation passed (one icon warning), and ./check had no FAIL and 1 WARN.
- I fast-forwarded submission main to 6dd0b8d. The remote SHA matched local and visibility stayed private.

Install:
- In a new, empty Claude Code config and a new project, I ran the README's one-line `/plugin install` command in an interactive session and accepted the marketplace and user scope.
- It recorded github alphakex2/never-say-it-twice, commit 6dd0b8d and version 0.8.1. The cached copy matches solution/.

Canary rerun:
- Against that installed copy, I used fresh private canaries. Claude passed the signing key straight to revise.
- The plugin stored `[redacted]`, with 0 store hits after the save, after a fresh session and after forget.
- The command, flag, variable name, reason and scope survived. The benign PAYMENTS_REGION value was kept.

Upgrade check:
- I seeded a disposable store with the 0.8.0 runtime. Under 0.8.1 the record was not changed.
- The value was still recalled into context and printed by list, show and why, and a revise copied it into history. Only forget removed it.

Docs and cleanup:
- I documented the upgrade finding, the redaction test scope, the verified GitHub version and a Known limitations section (moved scripts) in README.md and solution/README.md.
- I wrote evidence/step13/README.md and a HANDOFF note.
- I deleted the throwaway config, the seeded .env files, the upgrade store, the Step 12 clone and the canary file.

No helper agents were used.

**Files changed:** README.md, solution/README.md, HANDOFF.md, evidence/step13/README.md, this entry.

**Where it stands:** done once this commit is pushed. The repo stays private, and the submission form is untouched. The old-record cleanup is documented, not automated.
