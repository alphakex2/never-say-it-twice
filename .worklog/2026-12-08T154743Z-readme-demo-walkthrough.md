**Their words:**

[pasted: instructions to rework the README demo so a first-time reviewer can follow it in one Ubuntu terminal: open with given wording and `mkdir ~/nsit-demo && cd ~/nsit-demo`, explain inspecting an existing folder, a clean take, no parent CLAUDE.md; Option A launches Claude from ~/nsit-demo and pastes the setup prompt, Option B runs the fixture commands without the repeated top-level mkdir/cd; review install, guard, revoke and demo snippets in both READMEs, fix stale cache paths for 0.8.3 including custom config folders, use --project . and "$N"/"$ID" consistently, keep historical version references; test the walkthrough as written, keep runtime unchanged, work log, ./check, fast-forward push to the private remote, return a commit-pinned link, about 25 lines]

**What I did:**

README.md:
- I rewrote the demo section with the given opening and folder setup, how to inspect or move aside an existing folder, and the clean-take and parent-CLAUDE.md checks.
- Option A and Option B are written as asked.
- The guard steps now use `--project .` with an explanation, and `"$N"`/`"$ID"` throughout. The end-of-rule step has exact shell commands.
- I added how to set `N` in the Install section, covering a custom `CLAUDE_CONFIG_DIR`.

solution/README.md:
- I changed the guard, doctor and command-line snippets to the same `"$N"`/`"$ID"`/`--project .` form.
- Historical version references are kept, and runtime code is unchanged.

The walkthrough test:
- In throwaway home folders, so their real ~/nsit-demo was not touched, I installed with the README's GitHub one-liner and drove every step through tmux: Option B and steps 2–6 with the default config, then a custom config folder and Option A.
- Changes the test led to:
  - Option A as first written left the plugin's pre-Git data folder in the working tree, where `git add .` would commit it. Option A now runs `git init -q` before `claude`, and the retest committed only the 5 demo files.
  - I adjusted three expectations to what actually happened: the save prompt depends on the permission mode, Claude may say the web rule covers only apps/web, and Claude may run the alternative after a denial.
  - The guard-list comment now matches the real output, `"enforcing": true`.
- I deleted the test homes and configs afterwards.

No helper agents were used.

**Files changed:** README.md, solution/README.md, this entry.

**Where it stands:** done once pushed. The repo stays private.
