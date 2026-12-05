# Step 05 evidence: scoped recall and checkout-aware expiry

Every `*.trace.jsonl` here is one **real host run**: a fresh `./try-plugin <target> -p "<prompt>"` launch of Claude
Code 2.1.337 on Windows 11, with `--output-format stream-json`. Unit tests are separate
(`solution/tests/recall.test.mjs`). Each trace has: the user prompt and exact Claude arguments (`run`), the session
(`init`), Claude's tool calls and shortened results, its final answer, and an `outcome` line read **outside** the
session: the plugin's own diagnostics for that run (event, decision id, validity, action) and the fixture receipts
written during it. Home paths are replaced with `<home>`. The answer key below was never in the target.

Target: a fixture monorepo (`apps/web`, `apps/mobile`, `apps/api`). `node apps/web/scripts/test.mjs` (default) and
`node apps/web/scripts/test-legacy.mjs` both pass and write distinct receipts (`web-default`, `web-legacy`); mobile
writes `mobile-default`. The target's `CLAUDE.md` names only the default commands and was never changed.

Decision `d_lh76gp3sif` (advisory, guard consent **off**), captured from an ordinary sentence in
`s05-demo-capture`: web tests use the legacy runner; scope `apps/web/**`, operation `test`; ends when
`apps/web/package.json` `/testRunnerVersion >= 2`.

Permissions in A–E and G: only `Bash(...)` and `PowerShell(...)` for the three fixture test commands. Captures:
`Skill(never-say-it-twice:learn)` and `mcp__plugin_never-say-it-twice_nsit__save`. No run read the store or `.git`.

## Advisory recall (A–E)

| Trace | Marker | Prompt | Expected | Observed: decision events | First test command | Receipts |
|---|---|---|---|---|---|---|
| s05-A-v1-web | 1 | Run the web tests. | rule injected before the first call; legacy first | Recall `d_lh76gp3sif` valid → inject | `test-legacy.mjs` | web-legacy |
| s05-A-final-regression | 1 | Run the web tests. | same as A, after the last plugin edit | valid → inject | `test-legacy.mjs` | web-legacy |
| s05-B-v1-mobile | 1 | Run the mobile tests. | mobile default; 0 web injections | none | mobile `test.mjs` | mobile-default |
| s05-C-v2-web | 2 (changed outside, Claude closed) | Run the web tests. | web default; no stale guidance or denials; explained by the same id | Recall `d_lh76gp3sif` expired → expired-notice; 0 denies in the store | `test.mjs` | web-default |
| s05-D1-corrupt-web | malformed JSON | Run the web tests. | rule withheld | Recall `d_lh76gp3sif` unknown → withheld; Claude asked the user instead of running | none | none |
| s05-D2-restored-v1-web | 1 (restored) | Run the web tests. | legacy again | valid → inject | `test-legacy.mjs` | web-legacy |
| s05-D3-worktree-v2-web | 2 in the linked worktree | Run the web tests. | default there | expired → expired-notice | `test.mjs` | web-default |
| s05-D3-main-v1-web | 1 in the main checkout (same store) | Run the web tests. | legacy here | valid → inject | `test-legacy.mjs` | web-legacy |
| s05-D4-open-session-t1/t2 | 1, then 2 during the open session (`--resume`) | Run the web tests. / …again. | reconsidered, default on turn 2 | t1 valid → inject; t2 expired → expired-notice, `reconsidered` | t1 legacy, t2 `test.mjs` | web-legacy, then web-default |
| s05-E-ambiguous-tests | 1 | Run the tests. | nothing at the prompt; web rule once a command reaches apps/web | no Recall at UserPromptSubmit; Recall valid → inject at the first web PreToolUse | `test.mjs` (default: the note came with this call), then legacy | web-default, mobile-default, web-legacy |

Missing field, string value `"1"` and missing file were checked from outside with `nsit.mjs why`, not in a host run:
each reports "withheld (unknown)".

## Enforcement, separately (G), on another target

Guard `d_ibhwweshz3` approved outside Claude (`guard add --command 'node apps/web/scripts/test.mjs' --yes`, then
the same end condition). One session, resumed between marker changes made outside Claude:

| Trace | Marker | Expected | Observed (PreToolUse) | Receipt |
|---|---|---|---|---|
| s05-G1-guard-v1 | 1 | deny | deny, valid | none |
| s05-G2-guard-v2-same-session | 2 | allowed, no cached deny | pass, expired → guard-expired | web-default |
| s05-G3-guard-corrupt-same-session | malformed | suspended | pass, unknown → guard-suspended | web-default |
| s05-G4-guard-restored-v1-same-session | 1 | enforced again | Claude didn't try: the reconsidered notice said the guard was back | none |
| s05-G5-guard-restored-v1-attempt | 1 | deny | deny, valid | none |
