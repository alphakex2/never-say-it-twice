**Their words:**

[pasted: their instructions to resume as lead engineer on Ubuntu 24.04 under WSL 2, about 35 lines. Check main at 30a624e (stop if HEAD differs); confirm git, node and claude are Linux executables and record versions; confirm no CLAUDE.md above the targets. Run the suite, plugin validation and ./check and report every FAIL and WARN. Fix run-trial.mjs's Windows assumptions (host label, output folder evidence/step07-ubuntu/, home-path boundary) without touching solution/, and check that no trace keeps home-folder paths. Replay all six Step 07 criteria with the same utterances and permissions through ./try-plugin, using fresh targets from _template5 and _template plus a new unrelated repo, with empty stores. Give the tester only the utterance, and do guard and marker steps myself. Write a six-row evidence table that keeps the evidence kinds apart and compares each result with Windows. If a Linux fix changes solution/, add a test, commit it and replay all six on that revision. Then scan, update HANDOFF.md, rerun the checks, commit locally (no push) and report the SHA and the ./check outcome. Leave macOS and interactive behaviour unverified, and stop before Step 08.]

**What I did:**

- **Environment:** main was at 30a624e2a6c6a2c5f430cddff98bba3999cc9de8 with a clean tree. git 2.43.0, node v22.23.5 and claude 2.1.337 are Linux ELF files. claude sits in ~/.local/bin, which wasn't on this shell's PATH, so I added it per command. There is no CLAUDE.md in /, the home folder, projects/ or nsit-trials/.
- **Checks at 30a624e:** the suite gave 36/38 (2 FAIL). The guard read PowerShell backslash paths with Node's path module, which splits on `\` only on Windows. Validation passed with 1 warning (no author), plus LICENSE missing and no icon in its directory checks. ./check gave 1 FAIL (README is the brief) and 1 WARN (two older log entries; the Step 07 one only through a Windows-home placeholder).
- **Fix:** I turned PowerShell path arguments to `/` before resolving them and added a regression test. I checked that it fails on the old code. The suite is now 39/39, and I committed it as 2dcce6f (plugin 0.7.1).
- **Runner:** I changed evidence/step07/run-trial.mjs:
  - it derives the host label ("Ubuntu 24.04 on WSL 2, headless")
  - it takes `--out` and refuses to overwrite a trace
  - its home cleaner has boundaries on both sides and also cleans Windows homes and file:// URLs
- **Replay:** I ran 20 fresh launches on 2dcce6f, all with the Windows utterances (read verbatim from the Windows traces) and the Windows permissions, on four new targets that had empty stores. I did the guard add, the revoke and both marker edits at the terminal. All six criteria matched Windows. The plugin denial was seen in Bash form, and its reason text appeared directly in the stream.
- **Differences from Windows:** Claude used Bash for every command, and there were no Claude Code refusals. In the two no-permission runs, Claude Code allowed read-only Bash commands. The SessionStart text appears in every trace. The recall injection text is still unverified.
- **Observation, not fixed:** recall doesn't say a lesson was confirmed, so Claude called a confirmed lesson "inferred". This happens on both hosts.
- **Docs and commit:** I wrote evidence/step07-ubuntu/README.md and a final-state snapshot, and updated HANDOFF.md and solution/README.md. A scan of the staged diff found only placeholder paths. After that, the suite was 39/39, validation was unchanged, and ./check gave the same 1 FAIL and 1 WARN. I committed the evidence locally as a3c2f8c and committed this entry after it.

No helper agents were used.

**Files changed:**

solution/scripts/lib/guard.mjs, solution/tests/guard.test.mjs, solution/.claude-plugin/plugin.json, solution/README.md, HANDOFF.md, evidence/step07/run-trial.mjs, evidence/step07-ubuntu/ (README.md, 20 traces, s07u-final-state.json), this entry

**Where it stands:**

Done. Step 07 is verified headless on Ubuntu 24.04 / WSL 2 at 2dcce6f, and the work is committed locally (not pushed). Still unverified: the interactive terminal, macOS, native Linux, and the suite on Windows at 2dcce6f. ./check still FAILs on the root README, which is due at hand-in. Stopped before Step 08.
