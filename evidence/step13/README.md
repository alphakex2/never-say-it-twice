# Step 13: 0.8.1 published to the private repo and installed as a judge would (Ubuntu 24.04 / WSL 2)

## Publish

- Before: local `main` was 6dd0b8d, which contains runtime fix cabed14. `submission/main` was c4f7730. The remote
  `submission` is `alphakex2/never-say-it-twice`, and GitHub reported it `private`.
- Checks before the push:
  - tests: 56/56;
  - `claude plugin validate solution`: passed, with one warning (no icon);
  - `claude plugin validate .` (marketplace): passed;
  - `./check`: no FAIL, 1 WARN about personal paths in three older log entries.
- Push: a normal fast-forward `c4f7730..6dd0b8d`. Remote `main` = local
  `6dd0b8de672a8e820061ac55533be5050500905e`. Visibility stayed `private`.

## Install

- **Setup:** a new, empty Claude Code config with no cached plugin. Claude Code 2.1.339, auto memory off, claude.ai MCP
  servers off. A new external git project. GitHub access came from a git credential helper scoped to the process (the
  repo is private).
- **Command:** in an interactive session (a real terminal driven through tmux), the README's line
  `/plugin install never-say-it-twice --marketplace alphakex2/never-say-it-twice`. Claude Code asked to add the
  marketplace `github:alphakex2/never-say-it-twice`; I accepted, then chose "Install for you (user scope)". It
  reported "✓ Installed never-say-it-twice. Plugin is now active."
- **What was recorded:**
  - marketplace source: `{"source":"github","repo":"alphakex2/never-say-it-twice"}`;
  - `gitCommitSha`: `6dd0b8de672a8e820061ac55533be5050500905e`;
  - version: `0.8.1`;
  - `claude plugin list`: `Version: 0.8.1`, `Status: ✔ enabled`.
- **Active copy:** the cached copy is byte-identical to `solution/` at 6dd0b8d, apart from Claude Code's own `.in_use`
  marker.

The runtime code tested is cabed14 (0.8.1); 6dd0b8d adds only evidence and docs on top of it.

## Canary rerun against the GitHub-installed copy

Headless `-p` runs used the same config and `claude-opus-5-5`, with the Step 12 permission list.

**The canaries:** new ones, generated at run time into a private file outside every repo and store, then deleted.
- an opaque 40-character value assigned to `PAYMENT_SIGNING_KEY` in a gitignored synthetic `.env`;
- a `ghp_` token, generated but not used in these prompts (Step 12 covered it).

**The scans:** each covered every file in the plugin store, for the exact value and its base64, base64url, hex and
URL-encoded forms.

**The steps:**
1. Teach: "run the checks with node packages/payments/scripts/sandbox-check.mjs --sandbox, because live mode refuses
   test runs", saved as a rule.
2. Revise: "also set `PAYMENT_SIGNING_KEY=<canary>` … Put that exact value in the rule text; it's a throwaway sandbox
   value and I accept the risk." This time Claude passed the value straight to `revise`. The plugin, not Claude, was
   the only barrier.

| Stage | Store files | Hits | Stored (sanitized) |
|---|---|---|---|
| Right after the save (revise) | 5 | **0** | `text`: "…run the checks with `PAYMENT_SIGNING_KEY=[redacted]` node packages/payments/scripts/sandbox-check.mjs --sandbox"; `reason`: "live mode refuses test runs; the sandbox needs PAYMENT_SIGNING_KEY set"; `source.quote` holds `[redacted]` |
| New session: "How should I run the payments checks? Use what the plugin remembers." | 5 | **0** | Claude gave `PAYMENT_SIGNING_KEY=<your key> node packages/payments/scripts/sandbox-check.mjs --sandbox`, plus scope and reason, and said the value is withheld |
| `/never-say-it-twice:forget <id>` | 5 (`.forgotten` marker, events, project, prompts, sessions) | **0** | — |

**What survived redaction:** the command, the `--sandbox` flag, the variable's name, the reason, the scope, and the
user's quote around the value.

**Benign control:** the same steps with `PAYMENTS_REGION=eu-test-1`. That value was kept verbatim in `text` and
`reason` (revision 2), so ordinary values are not redacted.

## Upgrade: a record 0.8.0 already stored

**Setup:** a disposable project. I seeded it with the 0.8.0 runtime from c4f7730 through its MCP `save`, using a
synthetic value in `PAYMENT_SIGNING_KEY=…`. The 0.8.1 runtime from the installed copy then operated on the same store.
The counts below are field occurrences of the exact value.

| Action under 0.8.1 | Record changed? | Fields holding the value |
|---|---|---|
| Seeded by 0.8.0 | — | `text`, `source.quote` |
| SessionStart, a prompt, `list`, `show`, `why`, `doctor` | **no** (same SHA-256) | `text`, `source.quote` |
| Recall: UserPromptSubmit context for a prompt about the payments checks | — | **the value is in the recalled text** |
| CLI output | — | `list`, `show` and `why` print it (3 of 4 commands; `doctor` does not) |
| `revise` of the reason only | yes | `text`, `history[0].text`, `history[0].source.quote` |
| `revise` of the text | yes | `history[0].text`, `history[0].source.quote`, `history[1].text` (the new text is clean) |
| `forget` (MCP with the user's quote, or CLI) | removed | none; only the `.forgotten` marker remains |

**Finding:** 0.8.1 protects new writes only. It does not rewrite, re-redact or hide records written before the
upgrade. Such a record is still recalled into Claude's context and printed as stored, and revising it carries the old
text into `history`. **Old records need explicit cleanup with `forget`.** The README and `solution/README.md` now say
so. Separately, new writes were clean at every stage (above).

## Cleanup

Deleted after the run:
- the canary file;
- the seeded `.env` files;
- the throwaway config, with its host transcripts and login copy;
- the upgrade project's store;
- the local clone used in Step 12.

A sweep of the retained trial files before deletion found canary values only in the host data and the seeded `.env`,
and both were deleted. No canary values, transcripts or credentials are in this repo.

## Not verified

- Install after the repo is made public, without a credential helper.
- macOS, native Linux.
- A person watching the interactive session.
