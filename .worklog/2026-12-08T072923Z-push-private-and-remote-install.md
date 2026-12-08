**Their words:**

[pasted: instructions to push the verified submission to their private GitHub repository, then test the README's one-line install and the demo from that remote, keeping the repository private, about 35 lines]

Answer to my sign-in question: "Done, signed in"

**What I did:**

I checked HEAD (dbe8ba5, as expected), the branch (main) and ./check (no FAIL, the same 1 WARN). The one difference from the checkpoint was an untracked `.idea/` IDE folder, which I left alone and did not commit. I installed the GitHub CLI from Ubuntu's own repository; they signed in themselves. Through the GitHub API I confirmed the destination is alphakex2/never-say-it-twice, private, empty, with push rights. I added a separate remote, `submission`, kept `origin`, and pushed only main, without force. The remote main matches local dbe8ba5 and the repository is still private. Git reached GitHub through gh's credential helper passed per command, so the global git config is unchanged.

In a new Claude Code config folder with no earlier marketplace or plugin cache, I typed the README's exact `/plugin install never-say-it-twice --marketplace alphakex2/never-say-it-twice` in an interactive session (driven through tmux). It added the marketplace `github:alphakex2/never-say-it-twice` and installed plugin 0.8.0 from commit dbe8ba5. The two-step fallback was not needed.

In a practice repo built from the README's snippet:
- Taught the rule: only the save tool asked first.
- New session: web used the legacy runner; mobile used its default, and the web rule was not recalled there.
- Showed the decision and its store, `.git/never-say-it-twice/decisions/<id>.json`.
- Approved the guard: Claude first chose the alternative on its own; when told to run the exact command, the plugin denied it.
- With the guard still on, moved the marker to 2: a new session ran the default runner.

I kept the tested repo, made a clean practice repo, and added a launcher and a reset script beside it. No helper agents were used.

**Files changed:** none in the repo except this entry. It is local-only and not pushed.

**Where it stands:** done. The repository is private, and they decide when to make it public. This entry and `.idea/` exist only locally.
