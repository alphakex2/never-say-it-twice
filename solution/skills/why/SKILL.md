---
name: why
description: Explain which Never Say It Twice decisions and guards are active in this project and the reason behind each. Use when the user asks why something is blocked, why a rule exists, or what the project remembers.
allowed-tools: Bash(node:*)
---

# Why is this rule here?

Run this and report its output to the user in plain language, one line per rule or guard with its reason,
who enabled it and when:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/nsit.mjs" why
```

If it reports nothing remembered, say so. Never invent rules that the command did not print.
To lift a guard, tell the user the exact command to run themselves; do not remove guards on your own.
