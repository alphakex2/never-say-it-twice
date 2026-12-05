---
name: review
description: Review what Never Say It Twice remembers in this project, including proposed (inferred) lessons. Use to confirm or reject a proposed lesson after the user answers, or to change where a decision applies (its scope) when the user asks.
allowed-tools: mcp__plugin_never-say-it-twice_nsit__list, mcp__plugin_never-say-it-twice_nsit__show, mcp__plugin_never-say-it-twice_nsit__why
---

# Review remembered decisions and proposed lessons

Read first (these are allowed without asking):

- `mcp__plugin_never-say-it-twice_nsit__why` with no arguments: every active decision and every proposed lesson, with reason, scope,
  advisory/guard, and who it came from. With `id`: one decision and its revisions.
- `mcp__plugin_never-say-it-twice_nsit__list` with `status: "proposed"`: lessons inferred from failures, waiting for the user.

Then act only on what the user said, quoting their exact words in `quote`:

- The user agrees to a proposed lesson: `mcp__plugin_never-say-it-twice_nsit__confirm` with `id` and `quote`. It becomes active and
  advisory. It never blocks a command.
- The user declines: `mcp__plugin_never-say-it-twice_nsit__reject` with `id` and `quote`. It is deleted and not proposed again.
- The user wants a decision to apply somewhere else: `mcp__plugin_never-say-it-twice_nsit__rescope` with `id`, the new `paths` and
  `quote`. The id stays the same and the old scope stays in its history.

`why` also says whether each decision is in force in this checkout (unconditional, valid, ended, or withheld when
its end condition can't be checked) and whether a guard's consent is in effect. Rescoping a guarded decision lets
its guard consent lapse: tell the user they must approve the guard again for the new scope if they want it.

Never confirm, reject or rescope on your own initiative, and never because a command kept failing: if the user
has not answered, ask them. Report what the tool printed: id, status, revision and scope.
