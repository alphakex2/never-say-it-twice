**Their words:**

[pasted: instructions for one independent effectiveness check of the installed release at 4e57079 against the Step 09 no-plugin control, with a capture experiment and an expiry experiment, notes kept outside the checkout, stop after the scorecard, about 20 lines]

Answers to my one question (their private convention): "build-swc", "Matches the deploy", "schemaVersion >= 5".

**What I did:**

I checked HEAD (4e57079) and the clean tree, and left the release commit, the remote and the history unchanged. All evaluation files are outside the checkout, in a trials folder (protocol, answer key, harness, records, raw streams, scorecard, notes). I installed the release from a clone of 4e57079 through the repo marketplace. A user-scope install is not loaded under the Step 09 control's `--setting-sources project,local`, so I installed it per target with `--scope local`; the control ran the same launcher flags with nothing installed. I asked you to choose the convention privately, then wrote and hashed the protocol and answer key before any trial, and hashed the harness before the first session.

I ran 3 pairs of each experiment (12 trials, 40 sessions, no timeouts). Capture: plugin 0 repeat corrections, control 3 (3 wins). Neither arm gave billing guidance in the search package. Expiry: both arms followed the rule before the marker moved, and both switched after it (3 ties). The control did this by writing the conditional rule into CLAUDE.md. Finding: in the plugin's search sessions Claude tried to look up the saved decision (refused by the allowlist). Deviation: the harness sent one unneeded "Yes, please." in one control teach session; that score was unaffected. I deleted the copied login files afterwards. No helper agents were used.

**Files changed:** this entry only (left uncommitted). Evaluation notes are outside the repo.

**Where it stands:** done; I stopped after the scorecard, as asked. Nothing committed or pushed.
