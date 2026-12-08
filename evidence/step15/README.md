# Step 15: the pending failed command an older version kept (0.8.3, Ubuntu 24.04 / WSL 2)

**Question:** does `pending-failure.json`, written by 0.8.0, keep a secret past the upgrade?
`pending-failure.json` holds the last failed shell command per session for up to ten minutes, so a recovery can turn
it into a proposed lesson.

## Method

- **Project:** a disposable git project with `packages/payments/scripts/sandbox-check.mjs`. The script fails without
  `--sandbox` and passes with it.
- **Canary:** a new 40-character opaque value, generated at run time into a private file and deleted afterwards.
- **Each step:**
  1. ran a harmless command for real;
  2. passed the matching Claude Code hook event (`PostToolUseFailure` or `PostToolUse`) to the plugin runtime under
     test;
  3. scanned every file in the plugin store for the exact value and its base64, base64url, hex and URL-encoded forms.
- **Reporting:** only file names, field names, counts, and per entry whether it holds the value or `[redacted]`. The
  command and the value were never printed.
- **Runtimes:**
  - 0.8.0: the real c4f7730 runtime;
  - 0.8.2: the working tree at 8b308cb;
  - 0.8.3: the working tree at c447293.

## 0.8.0 writer, then 0.8.2 (the candidate before this step)

The failed command was `node packages/payments/scripts/sandbox-check.mjs --signature <value>`.

| Stage | Store files | Hits |
|---|---|---|
| 0.8.0 records the failure (the plugin wrote the file itself) | `events.jsonl`, `pending-failure.json` | **1 in `pending-failure.json`, field `<session>.command`**: the bare argument matched no 0.8.0 pattern |
| 0.8.2 SessionStart, 5 s later | same | **1, unchanged**: 0.8.2 cleaned decision records, not this file |
| 0.8.2 records a fresh failure with a new value in the same form | same | the fresh entry was stored `[redacted]`; the legacy entry still had the value |

**Result:** 0.8.2 failed the check. A fresh write was safe, but the legacy entry survived on disk for up to ten minutes.

## Fix: runtime commit c447293 (0.8.3)

- **Commits:** failing test `78a9246`, added to `solution/tests/legacy.test.mjs`; it fails on 8b308cb. The fix is in
  `solution/scripts/lib/lessons.mjs` and `nsit.mjs`.
- **Unsafe entries are never used:** an entry that current redaction would change is dropped whenever the file is read.
  This covers 0.8.0's bare opaque arguments, and also malformed entries.
- **Session start rewrites the file** without unsafe entries, and removes it when none is left. It waits at most
  0.5 s for the lock. The file is only a hint, so an unsafe entry is discarded, not repaired.
- **Tests:** 61/61.

## 0.8.0 writer, then 0.8.3

| Stage | Store files | Hits | Notes |
|---|---|---|---|
| 0.8.0 records the failure | `events.jsonl`, `pending-failure.json` | 1 (`<session>.command`) | — |
| **0.8.3 SessionStart, immediately**: before the timeout, any recovery or forget | `events.jsonl` | **0** | the only entry was unsafe, so the file was removed |
| 0.8.3 fresh failure with a new value | `events.jsonl`, `pending-failure.json` | 0 | stored with `[redacted]` |
| 0.8.3 benign failure (`… --reporter dot`), then recovery (`… --sandbox --reporter dot`) | plus `decisions/<id>.json` | 0 | lesson proposed: "In packages/payments, run `node packages/payments/scripts/sandbox-check.mjs --sandbox --reporter dot` instead of `node packages/payments/scripts/sandbox-check.mjs --reporter dot`", with both commands as evidence |

## When cleanup cannot write

Setup: another live process held the `pending` lock. That stands in for a busy store; a read-only or foreign-owned
store behaves the same way.

| Stage | Hits |
|---|---|
| 0.8.3 SessionStart (lock held) | 1 in `pending-failure.json` (`<session>.command`): **the old entry stays on disk** |
| A successful command in another session while the lock is held | still 1 in `pending-failure.json`, 0 anywhere else: the entry is never read into a lesson |
| Next 0.8.3 SessionStart with the lock free | 0; the file was removed |

**Residual risk:** while the store cannot be written, the legacy entry stays on disk. It is unused, and it is removed
at the next session start, failure or recovery that can write. Its ten-minute expiry only stops it from being used. It
is not a deletion.

## Scope of the redaction tests

The unit tests and canary runs cover specific shapes:
- listed token formats;
- `NAME=value` with a secret-sounding name;
- bare values of 20+ characters mixing upper case, lower case and digits.

A secret of another shape (short, lower case only, or under an innocuous name) is not detected. The plugin does not
claim to detect secrets in general.

## Cleanup

The disposable project and the canary file were deleted. A sweep of the retained trial files and of the new commits
found neither the value nor its first six characters.
