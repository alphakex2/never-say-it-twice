---
name: forget
description: Delete a remembered decision and everything Never Say It Twice keeps about it.
disable-model-invocation: true
allowed-tools: mcp__plugin_never-say-it-twice_nsit__show, mcp__plugin_never-say-it-twice_nsit__forget
---

# Forget a decision

The user's words: $ARGUMENTS

Find the decision id (`d_` followed by 10 letters or digits) in their words. If there is none, list decisions
with `mcp__plugin_never-say-it-twice_nsit__why` and ask which one; do not guess.

Call `mcp__plugin_never-say-it-twice_nsit__forget` with `id` and `quote` set to the user's words above, exactly as typed. This deletes
the decision, all its earlier revisions, and the diagnostics lines that mention it; only a note that the id was
forgotten remains. Then confirm with `mcp__plugin_never-say-it-twice_nsit__show` for the same id: it must report that the id was forgotten.
Tell the user it is gone. The project's CLAUDE.md is never touched.
