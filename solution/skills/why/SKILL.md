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

Explain the "in force in this checkout" line in plain words: *unconditional* (no end condition), *yes* (its
condition still holds), *no, ended* (the condition says it is over), or *withheld and any guard suspended*
(its end condition can't be checked: a missing or broken file, a missing or non-number value, or a kind this
version can't evaluate, such as a date). For a guard, say whether the user's consent is in effect; if not, give the
reason the tool printed (revoked, or the decision changed since the revision they approved).

If it reports nothing remembered, say so. Never invent rules the tool did not return. Guards are only approved or
lifted by the user at their own terminal: give them the exact command, e.g.
`node "${CLAUDE_PLUGIN_ROOT}/scripts/nsit.mjs" guard revoke <id>` (or `guard list` to inspect), and never run it
for them.
