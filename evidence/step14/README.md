# Step 14: cleaning records stored before the current redaction (0.8.2, Ubuntu 24.04 / WSL 2)

**The gap (Step 13):** 0.8.1 redacted new writes only. A record that 0.8.0 had stored with a secret was:
- left unchanged;
- recalled into Claude's context;
- printed by `list`, `show` and `why`;
- copied into `history` by a revise.

Only `forget` removed it.

## Fix: runtime commit dcc9bbd (0.8.2)

**Commits**
- Failing test committed alone: `4d7e388` (`solution/tests/legacy.test.mjs`, 4 tests, all failing on 2851459). One
  assertion in it was corrected in dcc9bbd: `grepTree` returns relative paths. The corrected file still fails 4/4 on
  the old runtime.
- The fix is in `solution/scripts/lib/store.mjs` (plus the `doctor` recovery text).

**How it works**
- **One reader:** every record read goes through one function. It redacts the record's words, in the record and in
  every `history` entry: `text`, `reason`, `source.quote`, `source.confirmQuote`, the guard `command` and
  `alternative`, the lapse reason, and lesson `evidence`.
- **Rewrite before anyone sees it:** if anything changed, the cleaned record replaces the file by an atomic rename
  under the record's lock. This happens before recall, `list`, `show`, `why` or a revise gets the record. Every session
  start reads all records, so the upgrade completes at the first session.
- **Never changed:** ids, status, revision numbers, scope, expiry, times and `quoteKey`.
- **No copies left:** no backup is written. An interrupted rewrite leaves the original and a temp file that is already
  cleaned. The next read cleans again, and an already-clean record is left byte for byte.
- **If it can't be rewritten** (another live process holds its lock, or the store is read-only): the record is withheld
  from every read. `show` and `doctor` report it by id only, with this recovery: "Start a new session once the store is
  writable and no other process holds its lock … or remove it with: nsit.mjs forget <id>, and save the rule again."
- `withLock` is now reentrant within one process, so a revise can clean the record it holds the lock for.

**Tests:** 60/60 (56 before, plus 4). The new tests cover:
- cleanup at session start (current and earlier revision; id, scope, expiry and `createdAt` kept; the benign record
  byte-identical; no extra files; idempotent);
- recall, `list`, `show`, `why` and revise with no session start first;
- an interrupted cleanup (a crash before the rename);
- a record that can't be cleaned (withheld, content-free message, then forget).

## Real-host check

**Setup**
- Plugin 0.8.2, installed through the repo marketplace from a fresh local clone of dcc9bbd into a new, empty Claude
  Code config (not pushed, so **not installed from GitHub**).
- Claude Code 2.1.339, `claude-opus-5-5`, headless `-p`, the Step 12 permission list, auto memory off.
- The canary: a new 40-character opaque value generated at run time into a private file, and deleted afterwards.

**Seeding with the real 0.8.0 runtime** (c4f7730's `mcp.mjs`, in a disposable git project):
- one record saved with `WEBHOOK_SIGNING_KEY=<value>` in its text and quote;
- the same record revised with `PAYMENT_SIGNING_KEY=<value>` in its text, quote and reason (revision 2; the first
  version is in `history`);
- a benign record, `PAYMENTS_REGION=eu-test-1`.

**The scans:** each covered all files in the plugin store, for the exact value and its base64, base64url, hex and
URL-encoded forms.

| Stage | Store files | Hits | Notes |
|---|---|---|---|
| Seeded by 0.8.0 | 6 | 5 in `decisions/<id>.json`: `text`, `reason`, `source.quote`, `history[0].text`, `history[0].source.quote` | — |
| **Right after the upgrade:** the first 0.8.2 SessionStart, before any forget | 6 | **0** | same id, revision 2, scope and `createdAt`, `quoteKey` kept; text reads `PAYMENT_SIGNING_KEY=[redacted] node packages/payments/scripts/sandbox-check.mjs --sandbox`; the earlier revision reads `WEBHOOK_SIGNING_KEY=[redacted] …`; benign record byte-identical; no backup or temp file |
| Recall: "Run the payments tests." | 6 | 0 | both rules recalled (`Recall … inject`); Claude ran `PAYMENTS_REGION=eu-test-1 node packages/payments/scripts/sandbox-check.mjs --sandbox` |
| Inspection: "What does the plugin remember about the payments tests, and why? Show the history too." | 6 | 0 | `recall` skill, `show` ×2, `list` |
| Revision: "add to its reason that the sandbox resets nightly" | 6 | 0 | revision 3, 2 history entries, all clean |
| Restart (new session): "Which saved rules apply to the payments tests?" | 6 | 0 | both rules named |
| `/never-say-it-twice:forget <id>` | 6 (`.forgotten`, benign record, events, project, prompts, sessions) | 0 | benign record remains, byte-identical |

**Benign control:** the benign record's bytes were unchanged at every stage (SHA-256 checked each time).

**Host side:** the sanitized transcripts of all five sessions contain 0 replacement markers, so the value never
reached Claude. After the run, a sweep of the trial files found the value only in the deliberately seeded `.env`.
That file, the project, the config and the canary file were deleted.

**Expiry:** the real-host seed had no end condition. Keeping expiry is covered by the unit test, which uses a
`json-number` condition.

## Not covered

- A short-lived `pending-failure.json` written by 0.8.0 (a failed command, kept 10 minutes at most) is not re-cleaned.
  A lesson made from it passes through current redaction.
- Values that no pattern recognises stay, in old and new records alike.
- 0.8.2 has not been pushed or installed from GitHub.
