**Their words:**

[pasted: Step 10 release-candidate instructions (resume from HANDOFF, resolve metadata and license, replace the root README, report the Step 09 results precisely, test the marketplace install from a clean environment, an interactive Ubuntu smoke test, regression suite, validation and ./check, commit locally, stop before pushing), about 40 lines]

Answers to my one bundled question:
- Owner name: "Kennedy Mutua (Recommended)"
- GitHub repo: "https://github.com/alphakex2/never-say-it-twice.git"
- License: "MIT (Recommended)"

**What I did:**

I checked the clone: main, HEAD f1a97b4, clean tree, no solution/ changes since 8f52aee; 54/54 tests; ./check gave 1 FAIL (root README) and 1 WARN (two older log entries). I read the two flagged entries without editing them: the Step 01 entry has a real Windows user-folder name in a path (committed in af3e909); the Step 07 entry's `C:\Users\x` is a placeholder. Both are already committed, so nothing from the Windows side is outstanding.

I asked one bundled question (owner, GitHub repo, license) and then set the marketplace owner and plugin author to the name only, added the repository, `"license": "MIT"`, an empty `network.hosts` and a root MIT LICENSE. I replaced the root README with a submission README (example, install, demo, data and deletion, guard forms, Step 09 results attributed to 8f52aee, platform status, link to the brief at dea90b7) and updated one line in solution/README.md. I committed that as 18d3d73.

I installed the plugin through the repo's marketplace from a fresh clone into an empty Claude Code config folder (only the login file copied in; the real config's files hashed unchanged; the folder deleted afterwards) and ran the demo headless on the installed copy: teach, web recall, mobile scope, guard deny, revoke keeps advice, expiry. I checked disable, enable, uninstall and the rm -rf data removal. One run of mine used too narrow an allowlist for the mobile step; I reran it and recorded both.

I drove an interactive `claude` session through tmux in a real terminal (no person watching): teach (only the save tool prompted), why, who and when (recall skill prompt), guard denial in the UI, revoke at the terminal, advice kept in a new session. I found one gap and left it: the denial's revoke hint has no full path. I wrote evidence/step10/README.md and a Step 10 section in HANDOFF.md. Before committing: 54/54 tests, both validations pass (only an optional icon warning), ./check no FAIL and 1 WARN (the same two entries), and a staged-diff scan found no private data. No helper agents were used.

**Files changed:** README.md, LICENSE, .claude-plugin/marketplace.json, solution/.claude-plugin/plugin.json, solution/README.md, HANDOFF.md, evidence/step10/README.md, this entry.

**Where it stands:** done locally, not pushed. Waiting on the owner for decisions before publishing: the Step 01 entry's real path, which stays in history; personal details in commit metadata; and the remote install, which can only be verified once the repo is public.
