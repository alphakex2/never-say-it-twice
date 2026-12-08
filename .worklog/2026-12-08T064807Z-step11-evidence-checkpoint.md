**Their words:**

[pasted: instructions for a documentation-only checkpoint closing out the effectiveness check (review the pending work-log entry, write a sanitized evidence/step11/README.md, stage only it and the work-log entries, commit locally, run ./check, stop before pushing), about 10 lines]

**What I did:**

I reread the work-log privacy rule in CLAUDE.md and scanned the pending entry 2026-12-08T063619Z-s11-effectiveness-check.md with ./check's own patterns and a few more (machine paths, host name, secret-like strings), without reopening it. Nothing matched, so it needed no human redaction.

While taking a representative pair from the records, I found a scoring issue in my harness. In 5 of 27 evaluation turns it had recorded a command that only reads the scripts as the "first action". I re-scored every turn using only commands that run a build: 0 first actions and 0 outcomes changed. I wrote evidence/step11/README.md with the release SHA, fixture, scoring, the six paired outcomes, two harness deviations (the extra teach turn and this classification issue), the lookup limitation in an unrelated package, and capture pair 2 as the example. Raw streams, records, the harness, the answer-key file and login files stay outside the repo; machine paths are written as `<trials>`. I staged only that README and the two work-log entries, checked the staged diff, and committed locally. No helper agents were used.

**Files changed:** evidence/step11/README.md, .worklog/2026-12-08T063619Z-s11-effectiveness-check.md, this entry.

**Where it stands:** done locally; not pushed, as asked. solution/ is unchanged.
