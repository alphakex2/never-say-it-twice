---
name: remember
description: Save a decision the user states explicitly, with the reason behind it, so later sessions in this project can recall it.
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

# Remember a decision

The user's words: $ARGUMENTS

Split them into the rule (`--text`) and the reason (`--reason`, usually after "because"). If there is no reason,
ask for one instead of saving. Keep the user's wording. Save it with one Bash call, each value in single quotes so
the shell expands nothing inside it (if a value contains a single quote, write it as ’ instead):

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/nsit.mjs" remember --text '<rule>' --reason '<reason>' --by user --via skill:remember
```

Add `--paths 'src/legacy/**'` only if the user named where the rule applies. Do not use heredocs, pipes or temp
files. Report the printed `id`, `revision` and whether it was a `duplicate` of an existing decision.
