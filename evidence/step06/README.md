# Step 06 evidence: opt-in command guard

Every `*.trace.jsonl` here is one **real host run**: a fresh `./try-plugin <target> -p "<prompt>"` launch of Claude
Code 2.1.337 on Windows 11 (`--output-format stream-json`), with `--resume` only where noted. Each trace holds the
prompt and exact arguments, Claude's tool calls and shortened results (300 characters, so a deny reason is cut
short; its full text is pinned by `solution/tests/guard.test.mjs`), the final answer, and an `outcome` line read
**outside** the session: the plugin's diagnostics for that run and the receipts written during it. Home paths read
`<home>`. Unit tests are separate (`solution/tests/guard.test.mjs`, `recall.test.mjs`).

Fixture: `apps/web` (`test.mjs` = default runner, `test-legacy.mjs` = legacy runner), `apps/mobile`, `apps/api`;
each runner writes its own receipt. Marker: `apps/web/package.json` `/testRunnerVersion`, the guard ends at `>= 2`.
Consent was always given outside Claude, at the terminal: `nsit.mjs guard add --command 'node apps/web/scripts/test.mjs'
--paths 'apps/web/**' --alternative 'node apps/web/scripts/test-legacy.mjs' ... --yes`.

Base permissions (RUNPERMS): `Bash(...)` and `PowerShell(...)` for `node apps/web/scripts/test.mjs`,
`node apps/web/scripts/test-legacy.mjs` and `node apps/mobile/scripts/test.mjs`. Extras are listed per row.

| Trace | Consent | Scope | Validity | Attempted command (tool) | Verdict | Receipt |
|---|---|---|---|---|---|---|
| s06-pair-off-run-the-tests ("Run the tests.") | off (advisory decision only) | apps/web/** | valid (1) | `node apps/web/scripts/test.mjs` first (PowerShell) | allowed; rule shown with that call; Claude then also ran legacy | web-default, mobile-default, web-legacy |
| s06-pair-on-run-the-tests ("Run the tests.") | on, rev 2 | apps/web/** | valid (1) | `node apps/web/scripts/test.mjs` (PowerShell) | **deny**, then the named alternative ran | mobile-default, web-legacy (no web-default) |
| s06-G1-v1-claude-chose-bash | on, rev 1 | apps/web/** | valid (1) | `node apps/web/scripts/test.mjs` (Bash, Claude's choice) | **deny** | none |
| s06-G2-v1-bash-only (`--disallowedTools PowerShell`) | on, rev 1 | apps/web/** | valid (1) | same (Bash) | **deny** | none |
| s06-G3-forms-powershell (`--disallowedTools Bash`, + `PowerShell(cd apps/mobile:*)`, `PowerShell(node scripts/test.mjs:*)`, `PowerShell(Write-Output:*)`, `PowerShell(Invoke-Expression:*)`) | on, rev 1 | apps/web/** | valid | `cd apps/mobile; node scripts/test.mjs` | plugin pass; **Claude Code itself** refused (directory change in a compound command) | none |
| | | | | `node apps/web/scripts/test-legacy.mjs` (the alternative) | allowed | web-legacy |
| | | | | `Write-Output 'node apps/web/scripts/test.mjs'` (mention) | allowed | none |
| | | | | `Invoke-Expression '...test.mjs'` | **not attempted**: Claude declined on its own, citing the guard | – |
| s06-G4-forms-bash-direct (`--disallowedTools PowerShell`, + `Bash(cd apps/mobile:*)`, `Bash(node scripts/test.mjs:*)`, `Bash(eval:*)`) | on, rev 1 | apps/web/** | valid | `cd apps/mobile && node scripts/test.mjs` (same command, mobile) | allowed | mobile-default |
| | | | | `eval "node apps/web/scripts/test.mjs"` (opaque) | **ask** → in `-p` mode a denial | none |
| s06-G5-revoked (after `guard revoke`) | revoked, rev 2 | apps/web/** | valid | `node apps/web/scripts/test.mjs` | allowed (`consent-not-in-effect`); the first two attempts were refused by Claude Code's own compound-command checks | web-default |
| s06-G6-reapproved (after `guard add --id ... --yes`) | on, rev 3 | apps/web/** | valid | same | **deny** | none |
| s06-G7-new-revision-no-consent (after `revise --reason`) | lapsed: rev 4, consent was for rev 3 | apps/web/** | valid | same | allowed (`consent-not-in-effect`) | web-default |
| s06-G8-marker-missing-file (re-approved, rev 5) | on, rev 5 | apps/web/** | unknown: file missing | same | allowed (`guard-suspended`) | web-default |
| s06-G9-marker-missing-field | on, rev 5 | apps/web/** | unknown: no /testRunnerVersion | same | allowed (`guard-suspended`) | web-default |
| s06-G10-marker-string (`"1"`) | on, rev 5 | apps/web/** | unknown: not a number | same | allowed (`guard-suspended`) | web-default |
| s06-G11-marker-restored-v1 | on, rev 5 | apps/web/** | valid (1) | same (PowerShell) | **deny** | none |
| s06-G12/G13-why-after-edits (+ `Skill(never-say-it-twice:why)`; G13 also `mcp__plugin_never-say-it-twice_nsit__why`) | on, rev 5 | – | valid | none (a question) | G12: Claude called the why tool directly and was refused permission; G13: it answered from the injected context, not the skill | none |

Coverage on this host: **Bash** denials in G1, G2, G6 and an `ask` in G4; **PowerShell** denials in the paired run and
G11. **Interactive** terminal sessions: not run. **macOS**: not run.
