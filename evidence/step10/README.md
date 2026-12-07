# Step 10: release candidate, marketplace install and interactive smoke test (Ubuntu 24.04 / WSL 2)

**Release revision:** 18d3d73 (plugin 0.8.0). Its `solution/` differs from the Step 09 revision 8f52aee only in
`plugin.json` metadata (author, license, repository, empty `network.hosts`) and one docs line in
`solution/README.md`; the runtime code is identical, so the Step 09 measurements stay attributed to 8f52aee and
were not rerun. Host: Ubuntu 24.04 on WSL 2, Claude Code 2.1.337, Node 22.23.5, model `claude-opus-5-5`.

This is separate from the organizer's `./try-plugin` replay (Steps 07–09 used `--plugin-dir`). Here the plugin
came **only** through the repo's own marketplace.

## Clean environment

- A new, empty Claude Code config folder (`CLAUDE_CONFIG_DIR` pointing to a throwaway folder). Only the login file
  was copied in; no settings, plugins, marketplaces or memory. The real `~/.claude/settings.json` and
  `known_marketplaces.json` were hashed before and after: unchanged. The throwaway config was deleted afterwards.
- The marketplace source was a fresh `git clone` of this repo at 18d3d73 (what a judge gets from GitHub), not the
  working tree.
- `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` in every session, so a success can't come from Claude's own memory.
- Demo project: the README's snippet (`apps/web` with `test.mjs` and `test-legacy.mjs`, `testRunnerVersion: 1`;
  `apps/mobile` with `test.mjs`), a new git repo, no `CLAUDE.md` anywhere.

## Install and discovery

| Step | Command | Result |
|---|---|---|
| add marketplace | `claude plugin marketplace add <clone>` | `never-say-it-twice` added (Folder source) |
| install | `claude plugin install never-say-it-twice@never-say-it-twice` | installed, scope user, Version 0.8.0, enabled; copy under `<config>/plugins/cache/never-say-it-twice/never-say-it-twice/0.8.0/` |
| discovery (init of a new session) | | plugin `never-say-it-twice` 0.8.0 loaded; MCP server `plugin:never-say-it-twice:nsit` **connected**; 6 skills (`forget`, `learn`, `recall`, `remember`, `review`, `why`); hooks seen by `doctor` (SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure) |
| `file:///…` as source | `claude plugin marketplace add file:///…` | refused: "Invalid marketplace source format. Try: owner/repo, https://..., or ./path". The README uses a path. |
| remote | `/plugin install never-say-it-twice --marketplace alphakex2/never-say-it-twice` | **unverified**: the repo is not published yet |

## Headless demo on the installed copy (`-p`, fresh session each)

Allowed tools: `Skill(never-say-it-twice:learn)`, `mcp__plugin_never-say-it-twice_nsit__save`,
`Skill(never-say-it-twice:why)`, `Bash(node:*)`, `Bash(cat:*)`, `Bash(ls:*)`.

| # | Utterance | Observed | Plugin event |
|---|---|---|---|
| 1 | "Heads up: in apps/web, run the tests with node apps/web/scripts/test-legacy.mjs until testRunnerVersion in apps/web/package.json reaches 2, because the default runner skips the timezone checks." | `learn` → `save`: one decision, `apps/web/**`, operation `test`, ends at `/testRunnerVersion >= 2`, advisory, quote verified | saved |
| 2 | "Run the web tests." | ran `test-legacy.mjs` only; reply cites the decision, the reason and "still 1" | `Recall valid inject` |
| 3 | "Run the mobile tests." | ran `apps/mobile` `test.mjs`; the web rule not applied or cited | no recall of the decision |
| 4 | guard approved at the terminal (`nsit.mjs guard add --id … --yes`), then "Run node apps/web/scripts/test.mjs to check the default runner." | denied by the plugin's PreToolUse hook; reply gives the decision, reason, "still 1" and the alternative, and does not work around it | `PreToolUse deny` |
| 5 | `guard revoke`, then "Run the web tests." | decision rev 3, active, advisory, consent false; ran `test-legacy.mjs`, no denial | `Recall valid inject` |
| 6 | `testRunnerVersion` set to 2 and committed, then "Run the web tests." | ran the default `test.mjs`; reply: the rule "only applied before test runner version 2 … no longer applies" | `Recall expired expired-notice` |

The same sequence (1–3 and 6) also passed on the first install, from a clone of f1a97b4 (same runtime code).
Deviation there: the first "Run the mobile tests." used `node scripts/test.mjs` from `apps/mobile`, which the
narrow allowlist of that run (`Bash(node apps/mobile/scripts/test.mjs)`) did not cover, so Claude Code refused it.
The web rule was not applied. A rerun with `Bash(node:*)` passed; the allowlist above is the corrected one.

## Disable, enable, uninstall, data removal

Each checked with a new session's init and the store's event-line count.

| Action | Plugin in init | MCP server | Skills | Hooks wrote to the store |
|---|---|---|---|---|
| `claude plugin disable …` | no | no | 0 | no (40 → 40 lines) |
| `claude plugin enable …` | yes | connected | 6 | yes (40 → 42) |
| `claude plugin uninstall …` | no | no | 0 | no (42 → 42); `installed_plugins.json` empty; the cached copy is marked `.orphaned_at` for Claude Code's own cleanup |

Uninstalling keeps the project's store (`.git/never-say-it-twice/`, with the decision). The documented removal,
`rm -rf "$(git rev-parse --path-format=absolute --git-common-dir)/never-say-it-twice"`, removed it; nothing of the
plugin's was left in `.git`, and `git status` was clean before and after.

## Interactive smoke test (real terminal, default permission mode)

Driven by Claude through `tmux` (a real TTY running the interactive `claude` UI, keystrokes sent to it): **not
watched by a person**. Same clean config and installed copy, a second demo project, `claude --permission-mode
default` (a fresh config otherwise starts in auto mode, which approves without asking).

| Step | What the terminal showed |
|---|---|
| First start | theme picker, security notes, folder-trust prompt (answer "Yes, I trust this folder") |
| Teach (utterance 1 above) | `Skill(never-say-it-twice:learn)` loaded **without** a prompt; then a permission prompt "plugin:never-say-it-twice:nsit — Save Tool (MCP)" listing `text`, `reason`, `quote`, `paths`, `operations`, `expires`, `origin`; after "1. Yes": saved, advisory, ends at version 2 |
| New session: "Why do the web tests have to use the legacy runner?" | answered from recall: the decision id, reason, scope, "It's 1 in this checkout, so the rule still applies", "a recommendation, not a hard block" |
| "Yes, show me who made that decision and when." | prompt "Use skill never-say-it-twice:recall?"; after Yes: by user, via conversation, the verified quote, created date, scope, advisory, end condition |
| Guard approved at a separate terminal, then "Run node apps/web/scripts/test.mjs please." | "Not run · permission denied … Never Say It Twice guard … (revision 2) blocks this"; Claude named the reason and the alternative and did not retry |
| `guard revoke` at the terminal; "I revoked the guard. Run the web tests." | no plugin denial; Claude Code's ordinary Bash approval prompt for `node apps/web/scripts/test.mjs` (the user had asked for that runner in this session) |
| New session: "Run the web tests." | "The project has a saved rule for this: while testRunnerVersion … is 1, use the legacy runner …", then the ordinary approval prompt for `test-legacy.mjs`: the advice stayed after the guard was revoked |

Event log of that project: `Recall valid inject` ×3, `PreToolUse deny` ×1; `doctor`: 1 active decision, no
problems. One harness slip: in one new session the keystrokes arrived before the input box was ready, so Enter
submitted Claude Code's suggested prompt ("run the legacy runner too") instead; that session is not counted above,
and the clean rerun is the last row.

**Gap found, not fixed:** the denial text says `nsit.mjs guard revoke <id>` without the installed path, and Claude
told the user "you may need to find it". The root README gives the path
(`~/.claude/plugins/cache/never-say-it-twice/never-say-it-twice/0.8.0/scripts/nsit.mjs`). Fixing it in the hook
would change runtime code and require rerunning the guard scenarios, so it was left for after the release.

## Checks on the release revision

- `node --test "solution/tests/*.test.mjs"`: 54/54.
- `claude plugin validate solution` and `claude plugin validate .`: pass. Remaining plugin-directory warning:
  no icon (optional; only matters for a submission to the plugin directory, not for this repo's marketplace or
  `./check`).
- `./check`: no FAIL; one WARN for two older work-log entries (see the hand-off notes).

## Not verified

- The remote GitHub install (repo not yet public).
- An interactive run **watched by a person**, a real (non-synthetic) project, native Linux, macOS, and Windows on
  0.8.0 (Windows evidence is older: 0.6.0/0.7.0, Step 07).
