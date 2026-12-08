**Their words:**

[pasted: instructions for a small README update (two setup options in the three-minute demo: a copy-ready Claude Code prompt first, then the Bash snippet), a privacy review of the local-only work-log entry, ./check, a commit, and a fast-forward push to the private submission remote, about 35 lines]

**What I did:**

I changed only the "A three-minute demo in a separate project" section of README.md:
- Step 1 now asks the reader to choose one of two options. Option A, "Already inside Claude Code? Paste this prompt", has their setup prompt word for word in a text block, followed by the line telling the reader to /exit, relaunch claude and continue with the "Heads up…" message. Option B, "Run these commands in your Ubuntu shell", has the existing snippet with one command per line, ending with `claude`.
- Step 2 now quotes the "Heads up…" message in a text block, so both options lead into it.
- The setup prompt names no runner preference or reason.

I checked the diff: code fences are balanced and steps are still numbered 1–6. I reviewed the earlier local-only entry, 2026-12-08T072923Z-push-private-and-remote-install.md, with ./check's privacy patterns plus extra ones (machine paths, login files, token words), without reopening it. Nothing matched, so it is included. solution/ and `.idea/` were left out of the commit. No helper agents were used.

**Files changed:** README.md, .worklog/2026-12-08T072923Z-push-private-and-remote-install.md (now committed), this entry.

**Where it stands:** committed and pushed to the private submission remote as a fast-forward. The repository stays private.
