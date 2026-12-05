---
name: recall
description: Look up a decision this project remembers (by id such as d_abcdefghij, or list them all) with its reason, who said it, when, and its revision. Use when the user asks what was agreed, why a rule exists, or for a specific decision id.
allowed-tools: mcp__plugin_never-say-it-twice_nsit__show, mcp__plugin_never-say-it-twice_nsit__list
---

# Recall a remembered decision

- For a specific id: call `mcp__plugin_never-say-it-twice_nsit__show` with `id`.
- To list every active decision: call `mcp__plugin_never-say-it-twice_nsit__list`.

Report exactly what the tool returned: `id`, `revision`, `status`, `text`, `reason`, `scope`,
`source.by`, `source.via` and `createdAt`. If it reports "no decision" or "was forgotten", say that nothing is
remembered under that id in this project. Never fill in a decision from memory or guesswork, and do not read the
store's files directly.
