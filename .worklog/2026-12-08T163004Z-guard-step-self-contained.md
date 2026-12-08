**Their words:**

[pasted: a docs-only request to make the README's optional guard step self-contained: replace "with N set as in Install" with the given sentence, start the guard block with the given N and test -f lines, run the remaining guard commands only if the file was found, otherwise print a short hint and leave the reviewer at the shell prompt, keep troubleshooting in Install, expect "found", the saved decision and finally "enforcing": true; verify the found and missing cases in a disposable demo folder, work log, ./check, fast-forward push to the private remote, return a commit-pinned link to the step, about 15 lines]

**What I did:**

I rewrote step 5 of the README demo:
- It uses the given sentence and starts the block with the two given lines.
- The guard commands are wrapped in `if test -f "$N"; then … else echo <hint>; fi`, so the block can be pasted in one go and never exits the shell.
- `guard add` output is silenced, and `guard list` is filtered to the `"enforcing"` line.
- Detailed troubleshooting stays in Install.

I tested it in a disposable demo folder with a saved decision, pasting the block in one go into an interactive bash:
- With the plugin in place it printed "found", the saved decision, and then `"enforcing": true`.
- With an empty config folder it printed "not found" and the hint.
- In both cases the shell stayed at its prompt in the demo folder.

I deleted the test folder afterwards. No helper agents were used, and runtime code is unchanged.

**Files changed:** README.md, this entry.

**Where it stands:** done once pushed. The repo stays private.
