---
name: why
description: Explain which Never Say It Twice decisions, guards and proposed lessons are active in this project, the reason behind each, where it applies, and who it came from (attribution). Use when the user asks why something is blocked, why a rule exists, who decided it, or what the project remembers.
allowed-tools: mcp__plugin_never-say-it-twice_nsit__why
---

# Why is this rule here?

Call `mcp__plugin_never-say-it-twice_nsit__why` (with `id` for one decision and its earlier revisions) and report its output in plain
language: the rule, its reason, where it applies, whether it is advisory or a guard, and who it came from. For a
decision from the user, give their words as recorded; for an inferred lesson, say it was inferred by Claude and
whether the user confirmed it.

If it reports nothing remembered, say so. Never invent rules the tool did not return. To lift a guard, tell the
user the exact command to run themselves; do not remove guards on your own.
