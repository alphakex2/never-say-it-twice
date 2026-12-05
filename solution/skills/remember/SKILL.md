---
name: remember
description: Save a decision the user states explicitly, with the reason behind it, so later sessions in this project can recall it.
disable-model-invocation: true
allowed-tools: mcp__plugin_never-say-it-twice_nsit__save
---

# Remember a decision

The user's words: $ARGUMENTS

Split them into the rule and the reason (usually after "because"). If there is no reason, ask for one instead of
saving. Call `mcp__plugin_never-say-it-twice_nsit__save` with structured arguments, never through a shell command:

- `text`: the rule, in the user's wording.
- `reason`: the reason, in the user's wording. Keep apostrophes, double quotes and other punctuation as typed.
- `quote`: the user's words above, exactly as typed (the tool checks them against what they sent).
- `paths`: only if the user named where the rule applies, e.g. `["apps/web/**"]`.
- `origin`: `"explicit"`.

Report the printed `id`, `revision`, scope, and whether it was a `duplicate` of an existing decision.
