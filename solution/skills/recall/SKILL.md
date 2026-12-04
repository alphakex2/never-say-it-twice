---
name: recall
description: Look up a decision this project remembers (by id such as d_abcdefghij, or list them all) with its reason, who said it, when, and its revision. Use when the user asks what was agreed, why a rule exists, or for a specific decision id.
allowed-tools: Bash(node:*)
---

# Recall a remembered decision

For a specific id:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/nsit.mjs" show <id>
```

To list every active decision:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/nsit.mjs" list
```

Report exactly what the command printed: `id`, `revision`, `text`, `reason`, `source.by`, `source.via` and
`createdAt`. If it exits with "no decision" or "was forgotten", say that nothing is remembered under that id in
this project. Never fill in a decision from memory or guesswork.
