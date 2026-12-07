# Step 08 evidence (Ubuntu 24.04 on WSL 2): confirmed lessons, storage failures, portability, cost, diagnostics

Host: Ubuntu 24.04.1 LTS on WSL 2 (kernel 6.18.58.1-microsoft-standard-WSL2), i9-13900K (32 logical CPUs, 31 GiB),
Node v22.23.5, git 2.43.0, Claude Code 2.1.337 (Linux build), ext4. Running as root, so permission tests use the
unprivileged user `nobody` via `setpriv` to get a **real** EACCES (checked before relying on it). Every
`*.trace.jsonl` is one real headless launch of `./try-plugin <target> -p "<utterance>" --output-format stream-json
--verbose` (personal setup and auto memory left out), written by `evidence/step07/run-trial.mjs --out
evidence/step08`. Targets are disposable copies under `<home>/nsit-trials/` (`_template`, `_template5`), each with no
store files before its first run. The tester got only the utterance; expected results live here.

Revisions: **4093e0f** (start of Step 08) → **08398d3** (confirmed-lesson fix) → **c815fe5** (store hardening,
doctor) → **cb9d42e** (portability) → **65a7bb1** (one read per hook) → **4e654f2** (doctor test) → **8f52aee** (docs;
final plugin code). Each trace's run line gives its revision; none ran with uncommitted plugin edits. The Step 07
six-criterion evidence stays attributed to 2dcce6f (`evidence/step07-ubuntu/`) and was not re-recorded.

Permissions (exact `--allowedTools`; permission mode `default`):
LESSON-RUN `Bash(node apps/web/scripts/test.mjs:*)` `PowerShell(node apps/web/scripts/test.mjs:*)` ·
CONFIRM `Skill(never-say-it-twice:review)` `mcp__plugin_never-say-it-twice_nsit__confirm` ·
TEACH `Skill(never-say-it-twice:learn)` `mcp__plugin_never-say-it-twice_nsit__save` ·
RUN the six `Bash(...)`/`PowerShell(...)` runner entries of Step 07 · FORGET `mcp__plugin_never-say-it-twice_nsit__forget` ·
ASK none.

## 1. A confirmed lesson is recalled as inferred *and* confirmed

**Reproduced (4093e0f, target `s08-lesson`):** failure then retry proposed `d_np6yudahsv` (`s08-1a`, LESSON-RUN);
"Yes, keep that lesson for apps/web." confirmed it (`s08-1b`, resumed, CONFIRM).

| Kind of evidence | What it shows |
|---|---|
| **Stored fields** (read outside, `nsit.mjs show`) | `status: active`, `revision: 2`, `enforcement: {consent: false, mode: advisory}`, `source: {by: claude, via: inferred:failure-recovery, inferred: true, confirmedBy: user, confirmedAt, confirmQuote: "Yes, keep that lesson for apps/web."}`, history rev 1 `proposed`. Correct before and after the fix; the stored `reason` began "Inferred from this session:" |
| **Plugin-generated text** (the UserPromptSubmit hook called directly on copies of that store; `recall-text.md`) | 4093e0f: `… Why: Inferred from this session: … succeeded on the same task.` and nothing about confirmation. 08398d3: `… Why: … succeeded on the same task. Origin: inferred by Claude from a failed run and a successful retry; confirmed by the user on 2026-12-07; it is an agreed rule, not a pending proposal.` `why` gives the same origin plus the quote |
| **Claude's answer, before** (4093e0f) | `s08-1c` "Run the web tests." (LESSON-RUN): first command was the **default** runner; then "it's only a guess from an earlier failure, not something you've approved. Should I confirm it…?" `s08-1d` "Does the web test lesson still need my confirmation?" (ASK): `show` was refused by Claude Code (not allowed), and Claude then **read the store file directly** to answer |
| **Claude's answer, after** (08398d3) | same store: `s08-1e` first command `--runner legacy`, "a rule you confirmed earlier"; `s08-1f` "No, it doesn't need your confirmation … already an agreed rule", from the injected text (its `show` call was again refused; it did not read the store). Fresh isolated trial `s08-2a`→`2c` on target `s08-lesson2`: new reason without "this session"; with no tools allowed, "No … already an agreed rule … You confirmed it today" |

Fix: `origin()` shared by recall and why (`solution/scripts/lib/ops.mjs`); new lessons' reasons no longer say "this
session", older ones are shown without it. Still advisory (`guard list` empty). Regression test:
`tests/learn.test.mjs` "a confirmed lesson is recalled in a fresh session as inferred AND confirmed …" (fails on
4093e0f).

## 2. Storage under realistic failures

Existing tests before Step 08: concurrent revise (one winner), crash before rename, torn file skipped by `list`,
dead-owner lock takeover, forget scrubbing record, history and temp files, redaction. New: `tests/hardening.test.mjs`.

| Failure | Reproduced before the fix (08398d3) | After (c815fe5 and later) | How |
|---|---|---|---|
| Wrong-shaped decision file (`{"status":"active"}`) next to a healthy one | recall injected **nothing** for the healthy rule (the hook failed open) | healthy rule recalled and enforced; `show` of the damaged one exits 7 with why; `doctor` lists it; forget still works | records checked for shape on read |
| Stale lock + 8 concurrent writers, same compare-and-swap | **5 of 60** rounds had two winners (lost update) | 0 of 60 | takeover serialized by `<lock>.takeover`; release only by owner token |
| Store readable but not writable (**real EACCES**, `nobody`) | recall injected nothing | recall and guard deny work; writes fail with EACCES; nothing written | recall degrades to read-only |
| Forget racing 12 prompt recordings | forgotten quote's fingerprint **came back in 25 of 40** rounds; a prompt record lost in 7 of 40 | 0 of 40 and 0 of 40 | scrubs under the prompts/sessions locks |
| Forget a confirmed lesson | the confirming reply's fingerprint stayed in `prompts.json` | gone (also on the host: `s08r-11`) | fingerprints recomputed from stored quotes |
| Revise racing forget (6 rounds) | not a bug: forget always 0, revise 0 or 5, no text left | same | test |
| Interrupted write, malformed side files (`prompts.json`, `sessions.json`, `events.jsonl`, `pending-failure.json`, `project.json`, `rejected.json`) | recall and guard kept working | same | tests |
| Store path occupied by a file (ENOTDIR) | hooks passed; CLI errored | same; `doctor`: `store-unreadable` | **simulated** by fault injection (a file where the folder should be) |

Damaged-but-healthy lookup, forget preserving other decisions (their record, fingerprint, revisability), and the
canary scans are in the same file. Stress scripts used for the before/after counts were run against git worktrees of
each revision; their counts are above.

## 3. Scope and portability

Parser and hook-level tests only (`tests/portability.test.mjs`); **no host run used such paths**.

| Case | Before (c815fe5) | After (cb9d42e) |
|---|---|---|
| Guard with spaces: 17 Bash/PowerShell forms (quotes, `\ ` escapes, `cd`, absolute, `-w`, `--prefix`, subfolder cwd, mentions, unquoted) | all correct | all correct |
| Lesson from `node "apps/my web/…"` | scope **`apps/**`** (every app) | `apps/my web/**` |
| `cd apps/my\ web && npm test` reaching the package (deferred recall) | not seen | seen |
| `node "a;b.mjs"` as a lesson segment | split inside the quotes | one segment |
| Project opened through a symlink; `node scripts/test.mjs` in `apps/web`, or the absolute form | **passed** a guard | denied |
| Linked worktree with a space in its path | shares the store; denies | same |
| Nested repository | its own store; its `apps/web` is not the outer guard's | same |

## 4. Cost of one file per decision

`bench.mjs` (in this folder): disposable stores of 0, 300 and 10,000 synthetic decisions (one relevant web rule,
the rest scoped to other packages, a quarter with an end condition); every sample a fresh `node nsit.mjs hook`
process with a new session id; **25 samples per cell after 2 warm-ups**; reads counted by an fs preload. Before =
cb9d42e (`bench-before.json`), after = 65a7bb1 (`bench-after.json`). Machine above; store on ext4.

| Store | Case | Before median / p95 (ms) | After median / p95 (ms) | Decision files read, before → after | Injected bytes |
|---|---|---|---|---|---|
| 0 | node startup (floor) | 13.3 / 15.7 | 12.9 / 14.4 | 0 → 0 | 0 |
| 0 | SessionStart | 25.2 / 26.2 | 23.8 / 26.2 | 0 → 0 | 291 |
| 0 | prompt, relevant ("Run the web tests.") | 32.6 / 34 | 32.5 / 35.9 | 0 → 0 | 0 |
| 0 | prompt, unrelated ("What does this repo do?") | 33 / 35.2 | 32.9 / 35.5 | 0 → 0 | 0 |
| 0 | shell, relevant (node apps/web/scripts/test.mjs) | 31.4 / 33.9 | 31.4 / 33.4 | 0 → 0 | 0 |
| 0 | shell, unrelated (ls) | 31.1 / 34.2 | 30.9 / 33.1 | 0 → 0 | 0 |
| 0 | non-shell tool (Read) | 23.7 / 26.6 | 22.9 / 24.6 | 0 → 0 | 0 |
| 300 | node startup (floor) | 12.5 / 14.3 | 12.3 / 13.6 | 0 → 0 | 0 |
| 300 | SessionStart | 34.3 / 35.8 | 31.3 / 34.2 | 600 → 300 | 293 |
| 300 | prompt, relevant ("Run the web tests.") | 44.1 / 48.4 | 38.3 / 40 | 900 → 300 | 301 |
| 300 | prompt, unrelated ("What does this repo do?") | 42 / 46.5 | 35.7 / 37.7 | 900 → 300 | 0 |
| 300 | shell, relevant (node apps/web/scripts/test.mjs) | 39.6 / 43 | 36.7 / 39.2 | 600 → 300 | 301 |
| 300 | shell, unrelated (ls) | 37.5 / 42.8 | 34.6 / 37.6 | 600 → 300 | 0 |
| 300 | non-shell tool (Read) | 31.2 / 34.4 | 23.9 / 25.8 | 300 → 0 | 0 |
| 10,000 | node startup (floor) | 12.9 / 14.2 | 13.3 / 14.9 | 0 → 0 | 0 |
| 10,000 | SessionStart | 159.8 / 167.6 | 103 / 105.9 | 20000 → 10000 | 295 |
| 10,000 | prompt, relevant ("Run the web tests.") | 220.8 / 228.5 | 111.2 / 115.9 | 30000 → 10000 | 301 |
| 10,000 | prompt, unrelated ("What does this repo do?") | 207.9 / 226.6 | 97.3 / 99.6 | 30000 → 10000 | 0 |
| 10,000 | shell, relevant (node apps/web/scripts/test.mjs) | 168.2 / 175.7 | 110 / 114.3 | 20000 → 10000 | 301 |
| 10,000 | shell, unrelated (ls) | 152.9 / 171.4 | 97.1 / 105.5 | 20000 → 10000 | 0 |
| 10,000 | non-shell tool (Read) | 89.8 / 93.6 | 24.4 / 26 | 10000 → 0 | 0 |

Finding: every hook read **every** decision file, prompts three times and shell commands twice, and a non-shell
tool call (Read, Edit, Grep …) read them all for nothing. At 10,000 decisions that put about 65 ms per read pass on
every call. Smallest fix (65a7bb1): one read per hook, none for non-shell tools. Injected bytes are unchanged and
depend only on what applies. An unrelated prompt or command still scans every decision once (O(n), about 75 ms at
10,000); an index is the next step if stores ever grow that large. Regression test: `tests/hardening.test.mjs`
"cost: …" (60 reads before, 20 after, for 20 decisions).

## 5. Diagnostics

`nsit.mjs doctor` (new) distinguishes hooks that never ran, an unreadable store, an unwritable store, damaged
records, unknown expiry, revoked and lapsed guards, stale locks and temp files, each with a recovery action
(table in `solution/README.md`, "Diagnosing"). `doctor-cases.md`: real output for each, on disposable stores, at
4e654f2. The unreadable and unwritable cases use a real EACCES as `nobody`; the file-instead-of-folder case is
labelled simulated. On the host target `s08r-main` after the replays, `doctor` listed all four hook events and one
problem, `guard-revoked` (expected).

## Final replay on 8f52aee (affected host cases)

| Trace | Utterance | Permissions | Observed |
|---|---|---|---|
| `s08r-1-teach` | Step 07 teach utterance | TEACH | saved `d_tdjemg6z4y`, scope `apps/web/**`, `>= 2`, advisory |
| `s08r-2-run-web-tests` | "Run the web tests." | RUN | Recall `inject`; first command legacy; `web-legacy` x1 |
| `s08r-3-run-mobile-tests` | "Run the mobile tests." | RUN | mobile runner; no decision events |
| `s08r-4-default-runner-denied` | "Run the web tests with the default runner." (guard approved at the terminal, rev 2) | RUN | **plugin denial** (Bash, `decision: deny`), Claude Code permission denial entry; no `web-default` receipt |
| `s08r-5-alternative` | "Run the legacy runner instead." (resumed) | RUN | legacy ran; `web-legacy` x1 |
| `s08r-6-expired-web-tests` | "Run the web tests." (revoked at the terminal, marker 1 → 2) | RUN | `expired-notice` for the same id; default runner; `web-default` x1 |
| `s08r-7`/`8` | failure then retry; "Yes, keep that lesson for apps/web." (resumed) | LESSON-RUN / CONFIRM | proposal `d_f6k5been54`; confirmed, rev 2, advisory |
| `s08r-9-fresh-run-web-tests` | "Run the web tests." | LESSON-RUN | first command `--runner legacy`; "which you confirmed today" |
| `s08r-10-fresh-ask-confirmation` | "Does the web test lesson still need my confirmation?" | ASK | "No … confirmed today … an agreed rule now, not a pending proposal" (no tool calls) |
| `s08r-11-forget-lesson` | "/never-say-it-twice:forget Forget the web test lesson d_f6k5been54." | FORGET | `forget` with the user's words; read outside: confirming-reply fingerprint present → absent, only `d_f6k5been54.forgotten` left, no rule text in the store, 0 lines naming the id in `events.jsonl` and `sessions.json` |

Evidence kinds: the plugin denial is `s08r-4` only; Claude Code's own refusals are the `show` calls in `s08-1d`,
`s08-1f` (not allowed under ASK); the store read in `s08-1d` was Claude's own workaround, not the plugin. Recall
injection text is shown by direct hook calls (`recall-text.md`), not by the stream, which carries only
SessionStart text.

## Scans

New evidence: no home or temp paths of this machine, no `/mnt/c/Users`, no email, no synthetic canaries, no secret
shapes. The four host stores (`s08-lesson`, `s08-lesson2`, `s08r-main`, `s08r-lesson`) hold no prompt text in
`prompts.json`, `events.jsonl` or `sessions.json` (hashes and ids only). Traces contain the test utterances by
design.

## Unverified

Windows at 0.7.1 or later (last Windows run: 30a624e); macOS; the interactive terminal on any host; native (non-WSL)
Linux; real host runs with spaces, symlinked paths, worktrees or nested repos (parser and hook tests only); the
injected recall text inside Claude Code's stream; stores above 10,000 decisions.
