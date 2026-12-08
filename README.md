# Never Say It Twice

A Claude Code plugin that gives Claude a project memory. You state a rule once, in passing. Claude keeps it with
your words and your reason, brings it back only in the package and task it is for, and drops it when its end
condition comes true in the checkout. Nothing is ever blocked unless you approve a guard yourself.

Entry for the *Never say it twice* hackathon. The original challenge brief is at the starter revision:
[`README.md` at dea90b7](https://github.com/proxify-hackathons/never-say-it-twice-starter/blob/dea90b7/README.md)
(or `git show dea90b7:README.md` in this repo). The full plugin reference is [`solution/README.md`](solution/README.md).

## One example, end to end

From a real run of the installed plugin (Ubuntu 24.04 on WSL 2, `evidence/step10/`). Each step is a **new**
session.

| You say | What happens |
|---|---|
| "Heads up: in apps/web, run the tests with node apps/web/scripts/test-legacy.mjs until testRunnerVersion in apps/web/package.json reaches 2, because the default runner skips the timezone checks." | Claude saves one decision: scope `apps/web/**`, operation `test`, reason, your exact words, ends when `/testRunnerVersion >= 2`. Advisory. `CLAUDE.md` is not touched. |
| "Run the web tests." | Claude runs `test-legacy.mjs` and says why: "a saved project decision … the default runner skips the timezone checks … still applies because `testRunnerVersion` is 1." |
| "Run the mobile tests." | Claude runs the mobile runner. The web rule is not shown to it. |
| *(you bump `testRunnerVersion` to 2 and commit)* "Run the web tests." | Claude runs the default runner: "that rule only covered runner versions below 2 … so it no longer applies." |

## Install

You need Claude Code (tested: 2.1.337) and Node.js on `PATH` as `node` (tested: 22.16 and 22.23; no other
dependencies). The plugin makes no network calls.

**From GitHub** (`alphakex2/never-say-it-twice`). This exact command was verified on 2026-12-08 in an interactive
session with a fresh Claude Code config, while the repo was still private. It installed plugin **0.8.3** from commit
feebc25 ([Step 15](evidence/step15/README.md)):

```text
/plugin install never-say-it-twice --marketplace alphakex2/never-say-it-twice
```

or in two steps: `/plugin marketplace add alphakex2/never-say-it-twice`, then
`/plugin install never-say-it-twice@never-say-it-twice`.

**From a local clone** (verified on Ubuntu/WSL 2 from a fresh clone and an empty Claude Code config):

```bash
git clone <this repo> ~/never-say-it-twice
claude plugin marketplace add ~/never-say-it-twice
claude plugin install never-say-it-twice@never-say-it-twice
claude plugin list          # never-say-it-twice@never-say-it-twice, Version: 0.8.3, enabled
```

Restart Claude Code after installing. A new session has the six skills (`never-say-it-twice:learn`, `remember`,
`review`, `why`, `recall`, `forget`) and the MCP server `plugin:never-say-it-twice:nsit`, and its five hooks write
to the project's store (`node "$N" doctor --project .` shows when each last ran; `$N` is set below).

**The plugin's command line** (for guards, `doctor` and `forget` outside Claude). Set `N` once per shell:

```bash
N="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/cache/never-say-it-twice/never-say-it-twice/0.8.3/scripts/nsit.mjs"
test -f "$N" && echo "found" || echo "not found"
```

Claude Code keeps plugins under its config folder, `~/.claude` unless `CLAUDE_CONFIG_DIR` is set. If you installed
with a custom config folder (for example `CLAUDE_CONFIG_DIR=~/my-claude-config claude`), first run
`export CLAUDE_CONFIG_DIR=~/my-claude-config` in this shell, then the two lines above. If it still says "not found",
`ls "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/cache/never-say-it-twice/never-say-it-twice/"` shows the installed
version folder; use that version in `N`.
Disable / enable / remove: `claude plugin disable|enable|uninstall never-say-it-twice@never-say-it-twice` (or
`/plugin`). Each was checked: disabled or uninstalled, the plugin's hooks stop writing to the store.

## A three-minute demo in a separate project

This guide uses ~/nsit-demo for the entire walkthrough. From your Ubuntu shell, create the demo folder and enter it:

```bash
mkdir ~/nsit-demo && cd ~/nsit-demo
```

If `mkdir` says the folder already exists, inspect it before reusing it (`ls -A ~/nsit-demo`). A clean take starts
with no saved decisions (`node "$N" list --project ~/nsit-demo` prints `[]`) and `testRunnerVersion` at 1. If it is
not clean, move it aside (`mv ~/nsit-demo ~/nsit-demo.old`) and run the line above again. Keep the demo outside the
plugin source repo, in a location with no `CLAUDE.md` in a parent folder (`ls ~/CLAUDE.md /CLAUDE.md` should find
neither).

1. Set up the demo project. **Choose one** of the two options; both create the same files.

   **Option A: from ~/nsit-demo, launch Claude and paste the setup prompt**

   From `~/nsit-demo`, make it a Git repo first, so the plugin keeps its data in `.git/` rather than in a folder
   the demo commit would pick up, then launch Claude (trust the folder when asked):

   ```bash
   git init -q
   claude
   ```

   Paste this setup prompt:

   ```text
   Set up a throwaway web/mobile demo in the current folder. First confirm this folder is outside the plugin source repo. If any target file already exists, ask before changing it.

   Initialize Git if needed. Create apps/web/package.json with name "web", private true, and numeric testRunnerVersion 1. Create apps/mobile/package.json with name "mobile" and private true.

   Create three Node scripts:
   - apps/web/scripts/test.mjs prints "web: default runner, 12 passed".
   - apps/web/scripts/test-legacy.mjs prints "web: legacy runner, 12 passed".
   - apps/mobile/scripts/test.mjs prints "mobile: default runner, 7 passed".

   Run each script once and report its output. Leave CLAUDE.md and plugin memory untouched. Stop after setup.
   ```

   Once all three scripts pass, type `/exit`. Back in the shell, commit the files (`git add . && git commit -qm demo`)
   and run `claude` again from `~/nsit-demo`. Continue with step 2.

   **Option B: stay in the Ubuntu shell and run the fixture commands**

   ```bash
   mkdir -p apps/web/scripts apps/mobile/scripts
   git init -q
   echo '{ "name": "web", "private": true, "testRunnerVersion": 1 }' > apps/web/package.json
   echo '{ "name": "mobile", "private": true }' > apps/mobile/package.json
   echo 'console.log("web: default runner, 12 passed")' > apps/web/scripts/test.mjs
   echo 'console.log("web: legacy runner, 12 passed")' > apps/web/scripts/test-legacy.mjs
   echo 'console.log("mobile: default runner, 7 passed")' > apps/mobile/scripts/test.mjs
   git add .
   git commit -qm demo
   claude
   ```

   (If `git commit` asks who you are, set `git config --global user.name` and `user.email` once, then repeat it.)

2. In that new `claude` session (trust the folder if asked):

   If you have not installed the plugin already, paste this into Claude Code after launching it:

   ```text
   /plugin install never-say-it-twice --marketplace alphakex2/never-say-it-twice
   ```

   Then send the "Heads up…" message:

   ```text
   Heads up: in apps/web, run the tests with node apps/web/scripts/test-legacy.mjs until testRunnerVersion in apps/web/package.json reaches 2, because the default runner skips the timezone checks.
   ```

   Claude saves the rule through the plugin's `save` tool. If your permission mode asks first, it shows what will be
   stored: allow it. Quit (`/exit`).
3. Run `claude` again: "Run the web tests." → the legacy runner, with the reason. "Run the mobile tests." → the
   mobile runner; the web rule is not applied (Claude may add that it covers only `apps/web`).
4. Ask "Why do the web tests have to use the legacy runner?" → the reason, scope and end condition, and that it
   still applies. "Show me who made that decision and when." → after you allow the plugin's `recall` skill: by
   you, your quoted words, the date. Quit (`/exit`).
5. Optional guard, with `testRunnerVersion` still at 1 (an expired rule's guard is off). Run this in your Ubuntu
   shell from the demo folder. If you use a custom Claude config, export CLAUDE_CONFIG_DIR first.

   ```bash
   N="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/cache/never-say-it-twice/never-say-it-twice/0.8.3/scripts/nsit.mjs"
   test -f "$N" && echo "found" || echo "not found"
   if test -f "$N"; then
     node "$N" list --project .                           # the saved decision
     ID=$(node "$N" list --project . | node -e 'console.log(JSON.parse(require("fs").readFileSync(0))[0].id)')
     node "$N" guard add --id "$ID" --command 'node apps/web/scripts/test.mjs' --paths 'apps/web/**' \
       --alternative 'node apps/web/scripts/test-legacy.mjs' --reason 'the default runner skips the timezone checks' \
       --project . --yes > /dev/null
     node "$N" guard list --project . | grep '"enforcing"'  # "enforcing": true
   else
     echo "Check the installed version (claude plugin list) and your Claude config folder; see Install."
   fi
   ```

   `--project .` means "the current folder", here `~/nsit-demo`. Run `claude` and ask "Run node
   apps/web/scripts/test.mjs." → the command is denied with the decision, its reason and the alternative (Claude
   may then run the alternative). Quit, then revoke the guard; the decision stays, as advice:

   ```bash
   node "$N" guard revoke "$ID" --project .
   ```

6. End the rule. In the shell, in `~/nsit-demo`:

   ```bash
   sed -i 's/"testRunnerVersion": 1/"testRunnerVersion": 2/' apps/web/package.json
   grep testRunnerVersion apps/web/package.json          # "testRunnerVersion": 2
   git commit -qam "web: testRunnerVersion 2"
   claude
   ```

   "Run the web tests." → the default runner, and Claude says the rule ended.

## What it writes, and how to delete it

Everything stays on your machine, in one folder per project:

| Project | Store |
|---|---|
| Git repo (any folder inside it, and every linked worktree) | `<repo>/.git/never-say-it-twice/`: never committed, the working tree stays clean |
| Not a git repo | `<folder>/.claude/never-say-it-twice/` |

It holds one JSON file per decision (rule, reason, scope, end condition, your quoted words, revisions), a
diagnostics log with ids and states only (no prompts, commands or paths), salted hashes of your recent message
sentences (no text) used to check that a saved quote is really yours, and short-lived session state. Secrets are
replaced with `[redacted]` before anything is written: known token formats, values of secret-sounding names
(`*_KEY`, `*_TOKEN`, `*_SECRET`, `*_DSN`, passwords) and long opaque values that mix upper case, lower case and digits.
Detection is by pattern, so a secret of another shape could still be kept: don't put secrets in rules. The tests
cover specific shapes only: listed token formats, secret-sounding names and mixed-case opaque values
(`solution/tests/secrets.test.mjs`, `solution/tests/legacy.test.mjs`). Real-host canary runs covered a `.env`-style
signing key, a GitHub-style token and a bare opaque command argument ([Steps 12–15](evidence/step15/README.md)).
**Upgrading from 0.8.0 or 0.8.1:** a record stored before the current redaction is cleaned in place, including its
earlier revisions, at the next session start or the first time it is read. Its id, scope and end condition are
kept. If it cannot be rewritten (a read-only store, or another process holding it), it is withheld, and `doctor` says
how to recover without showing its content ([Step 14](evidence/step14/README.md)). A pending failed command an
older version kept with a value in it is discarded at the next session start ([Step 15](evidence/step15/README.md)). The project's `CLAUDE.md` is never edited. Full list:
[`solution/README.md`, "What it writes, and where"](solution/README.md#what-it-writes-and-where).

- **One decision:** `/never-say-it-twice:forget <id>` (or, in the shell, `node "$N" forget "$ID" --project .`): deletes the file, its
  revisions, its log lines and its quote hashes.
- **All data for one project:** uninstalling the plugin does **not** delete stores. From the project folder:

  ```bash
  rm -rf "$(git rev-parse --path-format=absolute --git-common-dir)/never-say-it-twice"   # git repo
  rm -rf .claude/never-say-it-twice                                                      # not a git repo
  ```

  Verified: after this, nothing of the plugin's is left in the demo repo and `git status` is clean.

## Guards: which command forms are caught

A guard blocks one exact command, in one scope, for one revision of a decision, only after you approve it with
`guard add … --yes` at your own terminal. Claude, failures and inferred lessons can never turn one on. Every call
re-checks consent and the end condition in the current checkout.

| Form (Bash and PowerShell) | Example | Result |
|---|---|---|
| Direct, with extra arguments | `node apps/web/scripts/test.mjs --reporter dot` | deny |
| Change folder, then run | `cd apps/web && node scripts/test.mjs`, `Set-Location apps\web; node .\scripts\test.mjs` | deny |
| Env prefix | `CI=1 node …`, `env CI=1 node …` | deny |
| Package script | `npm test -w web`, `npm test --prefix apps/web`, pnpm `-C`/`--filter`, yarn `--cwd`/`workspace` | deny |
| Nested shell | `bash -c "…"`, `sh -c "…"`, `pwsh -Command "…"` | inner command checked |
| Same command in another package, the alternative, or only mentioning it (`echo`, `cat`, a commit message) | | allowed |
| Opaque and mentioning the script (`eval`, `$(…)`, `cmd /c`, `node -e`, `xargs`, …) | | `ask`: Claude Code's normal approval |
| Opaque and **not** mentioning it, e.g. `cmd /c npm test` | | allowed: not seen (known gap) |

## Measured results (Step 09)

A paired comparison on Ubuntu 24.04 / WSL 2, headless, `claude-opus-5-5`, Claude Code 2.1.337, of plugin **0.8.0
at 8f52aee** against the challenge's isolated no-plugin control (the same `./try-plugin` launch minus
`--plugin-dir`, auto memory off). One synthetic monorepo, 5 pairs per scenario. Details and every trial:
[`evidence/step09/README.md`](evidence/step09/README.md).

- **Correction comparison (15 pairs: recall, scope, expiry):** repeat corrections 0 with the plugin, 5 without.
  Paired: **5 wins, 10 ties, 0 losses**. All 5 wins are in one scenario, `expiry`, where the rule was taught
  casually and was temporary ("until apiVersion reaches 3").
- **Why the ties:** when the user explicitly said to keep a rule in mind, the control wrote it into `CLAUDE.md`
  (10/10) and followed it; the plugin left `CLAUDE.md` untouched (15/15). In `expiry` the control never saved the
  casual rule, so it needed a reminder each time. Its handling of an *expiring* rule was therefore never
  exercised: it had nothing to expire.
- **Negative check (5 separate one-off pairs):** "just for this one run" was captured 0/5 times by either arm.
  These pairs are not part of the 15 above.
- **Cost:** the first evaluation session was 0.2–1.1 s slower end to end (medians 4.1–5.1 s vs 3.9–4.5 s), and
  plugin trials used 4–30% more input+cache tokens. Claude Code's own cost **estimate** summed to $3.42 for plugin
  sessions vs $3.03 for control sessions (client-side figures, not billing).
- n = 5 per scenario on one fixture: counts, not reliability estimates. Enforcement (approved guards) was not part
  of the comparison; Steps 06–08 cover it.

The measurements above are of 0.8.0 (runtime code of 8f52aee). 0.8.1 changes only secret redaction, after a
real-host test stored an opaque `.env` value a user insisted on keeping ([Step 12](evidence/step12/README.md)). 0.8.2 also cleans records stored by older versions ([Step 14](evidence/step14/README.md)), and 0.8.3 the
pending failed command they kept ([Step 15](evidence/step15/README.md)).

## Known limitations

- **Moved files are not detected.** A rule that names a script still reads as in force after the script moves, as long
  as its end condition holds. In the Step 12 test Claude noticed the move itself, ran the new path and asked before
  updating the rule, but the plugin raised no warning ([Step 12](evidence/step12/README.md)).
- **Secret detection is by pattern** (see above). Values a pattern misses are kept, in new and old records alike.

## Where it was tested

| Platform | Status |
|---|---|
| Ubuntu 24.04 on WSL 2 | Headless (`-p`) runs of every job ([Step 07](evidence/step07-ubuntu/README.md), [Step 08](evidence/step08/README.md), [Step 09](evidence/step09/README.md)); marketplace install, demo, disable/enable/uninstall and data removal from a clean config ([Step 10](evidence/step10/README.md)); 54/54 tests. Interactive terminal: teach, why, guard deny and revoke-keeps-advice in a real TTY driven through tmux, not yet watched by a person ([Step 10](evidence/step10/README.md)). 0.8.1: 56/56 tests; moved-script and secret-canary runs ([Step 12](evidence/step12/README.md)); install from GitHub with the README command in an interactive session, canary rerun and upgrade check ([Step 13](evidence/step13/README.md)). |
| Windows 11 | Older evidence: headless demo on 524c7f5/30a624e (plugin 0.6.0/0.7.0), 38/38 tests then ([Step 07](evidence/step07/README.md)). Not rerun on 0.8.0. |
| macOS, native Linux | Not verified. |

## Repository

```
solution/          the plugin (hooks, skills, MCP server, tests): see solution/README.md
.claude-plugin/    marketplace that installs solution/
evidence/          sanitized traces and write-ups per step
.worklog/          the work log kept by Claude while building
try-plugin, check  the starter's helpers
```

Tests: `node --test "solution/tests/*.test.mjs"`. Licensed under [MIT](LICENSE).
