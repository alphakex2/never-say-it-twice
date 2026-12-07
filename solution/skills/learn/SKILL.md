---
name: learn
description: Save a lasting project rule the user states in ordinary conversation, such as a correction with a reason ("For web tests, use the legacy runner because ..."). Not for one-off requests that only apply to the current task, and not for words the user is quoting, reporting or asking about.
---

# Learn a rule from what the user said

Use this only when the user's own message sets a rule for this project from now on: a correction, a convention,
"use X, not Y, because Z". Save nothing, and say nothing about saving, when:

- it is a one-off request for the current task only ("just this once", "for this run", "right now");
- the user is quoting, reporting or asking about someone else's words ("my colleague wrote: ...", "is it true that ...?");
- there is no reason given and none is clear from their message (ask for the reason instead).

To save, call the `mcp__plugin_never-say-it-twice_nsit__save` tool with structured arguments (never a shell command):

- `text`: the rule, in the user's wording.
- `reason`: why, in the user's wording, usually after "because". Keep their punctuation and quotes as typed.
- `quote`: the user's sentence(s) that state the rule, copied exactly from their message. The tool checks this
  against what they sent and refuses a paraphrase.
- `paths`: where it applies, as project-relative globs. "web tests" in a repo with `apps/web` means
  `["apps/web/**"]`; look at the folders if unsure. Omit only if it applies to the whole project.
- `operations`: the task it is about, e.g. `["test"]` for "web tests" (one of test, build, lint, deploy, start).
  Omit if the rule is about everything in that place.
- `expires`: only if the user says when the rule ends in terms of a number in a JSON file ("until
  testRunnerVersion in apps/web/package.json is 2"): `{"kind":"json-number","file":"apps/web/package.json",
  "pointer":"/testRunnerVersion","op":">=","value":2}`. The rule ends once that condition is true. Don't invent one.
- `origin`: `"conversation"`.

If the user is changing a rule that is already saved (its wording, its reason, or when it ends: "change the reason
on the web test rule: ..."), do not save a second one. Find its id (it is usually in the remembered decisions you
were shown; otherwise `mcp__plugin_never-say-it-twice_nsit__list`) and call `mcp__plugin_never-say-it-twice_nsit__revise`
with `id`, `quote` (their sentence, exactly) and only what changed: `text`, `reason` or `expires`. The id stays the
same and the old version stays in its history. If it was a guard, tell the user its consent lapsed with the change.

Then tell the user in one line what was saved: the id, the scope, that it is advisory (nothing is blocked), and
whether it was a `duplicate` of a decision already saved. Then carry on with what they asked.
