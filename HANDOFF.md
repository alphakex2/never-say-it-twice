# Build handoff (for a fresh build chat)

Author notes, not part of the plugin. The challenge brief is `README.md` (it stays as-is until hand-in). The
plugin docs are `solution/README.md`.

## Where things stand (after Step 03)

- **Plugin:** `solution/`. One Node entry point, `scripts/nsit.mjs`, with modules in `scripts/lib/`
  (`identity`, `store`, `redact`). Skills: `remember` (user-invoked only), `recall`, `why`.
- **Storage:** one JSON file per decision, in `<repo>/.git/never-say-it-twice/` (non-git folders:
  `<folder>/.claude/never-say-it-twice/`). See `solution/README.md` for the record shape and why this design.
- **Guards:** a decision with `enforcement.consent: true`, set only by `guard add … --yes`. PreToolUse denies a
  matching Bash command.
- **Tests:** `node --test "solution/tests/*.test.mjs"`, 15 tests.
- **Test target:** a fixture git repo outside this repo, written as `<target>`, with a receipt script
  (`node scripts/make-receipt.mjs`). A second, unrelated repo with the same folder name is used for negative
  tests.

## How to test for real

- `./try-plugin <target> -p "<one utterance>" --output-format stream-json --verbose`: a fresh launch each time.
- In `-p` mode, a skill Claude calls on its own needs `--allowedTools "Skill(never-say-it-twice:recall)"`
  (interactive mode asks instead).
- Check results from outside the session (`nsit.mjs show <id> --project <target>`), not from Claude's answer.

## Lessons from real runs

- Claude Code's safety check blocks heredocs containing `{"`. Skills pass values as single-quoted flags.
- Without the skill permission, Claude fell back to reading the store file directly. The data was right, but
  it didn't go through the plugin.

## Agreed decisions

- Never edit the target's `CLAUDE.md`. Recall goes through scoped hook context.
- A guard needs explicit consent for the specific command and scope.
- Expiry is stored now (`date`, `json-number`) and evaluated in Step 05. Branch-merge detection is a possible
  extension.
- Root README: at hand-in, replace it with a submission README linking `solution/README.md` and the original
  brief.

## Open

- Marketplace owner is still `"Your name"` (the user will supply it).
- macOS unverified; minimum Node version not set; no license chosen.
- The interactive terminal path hasn't been watched yet.

## Next: Step 04

Conversational capture.
