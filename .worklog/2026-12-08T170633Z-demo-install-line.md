**Their words:**

[pasted: a request to make the README demo section self-contained by adding, right after the setup options and before the "Heads up…" message, the instruction "If you have not installed the plugin already, paste this into Claude Code after launching it:" followed by a text block with `/plugin install never-say-it-twice --marketplace alphakex2/never-say-it-twice`; the message ends at that line, with the code block left open and no further instructions, about 8 lines]

**What I did:**

I tested the new step in a throwaway home folder before writing it down. I set up Option B, launched `claude`, pasted the install line, and sent the "Heads up…" message in that same session. The rule was saved without a restart.

I then added the instruction and the install block to step 2 of the README demo, between the setup options and the "Heads up…" message. Runtime code is unchanged, and I deleted the test folder. No helper agents were used.

**Files changed:** README.md, this entry.

**Where it stands:** committed locally and not pushed. Their message stopped mid-code-block and didn't say whether to push, so I'm waiting for them.
