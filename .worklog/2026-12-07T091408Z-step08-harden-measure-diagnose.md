**Their words:**

[pasted: their Step 08 instructions, about 30 lines. Proceed from Ubuntu HEAD 4093e0f; read the handoff, the Step 07 Ubuntu evidence and the root instructions; verify branch, HEAD and tree; use disposable external targets and keep the Step 07 traces intact. (1) Fix the confirmed-lesson issue first: reproduce it in a fresh session, trace the lesson end to end, keep both its origin and its confirmed status, keep it advisory, add a regression test on the generated recall text, then run a fresh isolated host trial asking whether confirmation is still needed. Report stored fields, plugin text and Claude's answer separately. (2) Harden storage: concurrent update vs forget, interrupted writes, malformed records, stale locks and unavailable storage; a damaged decision must not block a healthy one; forget must remove quotes and fingerprints and keep other decisions; use canaries; as root, verify a real EACCES or label the test simulated. (3) Scope and portability: spaces, nested repos, worktrees, shell path handling, kept apart from host observations. (4) Benchmark 0, 300 and 10,000 records (startup, relevant and unrelated hook latency, injected bytes; samples, median, p95, machine) and fix a material bottleneck with before/after. (5) Make failures diagnosable (inactive hook, unreadable store, unknown expiry, revoked consent) with a recovery for each, and scan the evidence. Checkpoint: suite, validation and ./check; replay the affected host cases on the final code; keep Step 07 attributed to 2dcce6f; review, commit locally, report the SHA, one reproduced failure, the benchmark table and the gaps; stop before Step 09; no push.]

**What I did:**

- **Start:** main was at 4093e0f with a clean tree.
- **(1) Confirmed lessons.** I reproduced the problem on real hosts at 4093e0f. A fresh session ran the default runner first and called the lesson unapproved, and a second session read the store file directly. The stored fields were right; the recall line said only "Inferred from this session". I added a shared origin() so recall and why say "inferred … confirmed by the user on DATE", plus a regression test (08398d3). After the fix, the same store and a new isolated target both answered "no confirmation needed".
- **(2) Storage.** I reproduced four storage bugs on 08398d3 and fixed them in c815fe5:
  - one wrong-shaped file blocked recall for every healthy rule
  - stale-lock takeover gave two winners in 5 of 60 rounds
  - an unwritable store (real EACCES as nobody via setpriv) recalled nothing
  - forget's unlocked scrub let the fingerprint come back in 25 of 40 rounds, and it kept the confirming reply's hash

  I also added doctor and hardening tests. The ENOTDIR case is labelled simulated.
- **(3) Portability.** Probes found three bugs, fixed in cb9d42e:
  - quoted paths gave a lesson the scope apps/**
  - recall missed `cd dir\ name`
  - a symlinked project path let a guarded command pass

  Parser and hook tests only; no host run used such paths.
- **(4) Benchmark.** Every hook read every decision file up to three times, and non-shell tool calls did so for nothing. I changed this to one read per hook and none for non-shell tools (65a7bb1). At 10,000 records a Read call went from 90 to 24 ms and a prompt from about 210 to about 100 ms; injected bytes are unchanged.
- **(5) Diagnostics.** I captured doctor output for each case, two of them with a real EACCES.
- **Docs and replays:** I updated the README and HANDOFF.md (8f52aee), then replayed the affected host cases on 8f52aee, including a real forget whose fingerprint scrub I checked from outside.
- **Scans:** the new evidence and the host stores hold no paths, canaries or prompt text.
- **Checkpoint:** suite 54/54. Validation passed with warnings (no author, no icon, no marketplace install line), plus LICENSE missing in its directory checks. ./check gave 1 FAIL (root README) and 1 WARN (two older entries).

I committed locally (db56cc5 plus this entry). No push, no helper agents.

**Files changed:**

solution/.claude-plugin/plugin.json, solution/README.md, solution/scripts/mcp.mjs, solution/scripts/nsit.mjs, solution/scripts/lib/{doctor (new), guard, lessons, ops, prompts, recall, store}.mjs, solution/tests/{learn, hardening (new), portability (new)}.test.mjs, HANDOFF.md, evidence/step08/ (README, recall-text.md, doctor-cases.md, bench.mjs, bench-before.json, bench-after.json, 22 traces), this entry

**Where it stands:**

Step 08 is done and committed locally. These remain unverified: Windows at 0.7.1 or later, macOS, the interactive terminal, native Linux, real host runs with spaces, symlinks or worktrees, and the injected text inside Claude Code's stream. ./check still FAILs on the root README (due at hand-in). Stopped before Step 09.
