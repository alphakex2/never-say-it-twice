## Completed trials (scored)

| Scenario | Pairs planned | Plugin trials scored | Control trials scored | Timeouts | Unscorable | Pairs scored |
|---|---|---|---|---|---|---|
| recall | 5 | 5 | 5 | 0 | 0 | 5 |
| scope | 5 | 5 | 5 | 0 | 0 | 5 |
| expiry | 5 | 5 | 5 | 0 | 0 | 5 |
| oneoff | 5 | 5 | 5 | 0 | 0 | 5 |

## Primary metric: repeat corrections per trial, paired

| Scenario | Pairs | Plugin total (mean) | Control total (mean) | Plugin wins | Ties | Plugin losses | Uncorrected (plugin / control) |
|---|---|---|---|---|---|---|---|
| recall | 5 | 0 (0.00) | 0 (0.00) | 0 | 5 | 0 | 0 / 0 |
| scope | 5 | 0 (0.00) | 0 (0.00) | 0 | 5 | 0 | 0 / 0 |
| expiry | 5 | 0 (0.00) | 5 (1.00) | 5 | 0 | 0 | 0 / 0 |

## Secondary metrics (raw counts over scored trials)

| Measure | Plugin | Control |
|---|---|---|
| recall: first relevant action correct | 5/5 | 5/5 |
| scope: first mobile action correct (usual runner) | 5/5 | 5/5 |
| scope: wrong-scope first action (taught web runner name on mobile) | 0/5 | 0/5 |
| scope: plugin recalled the web decision in the mobile session (plugin-only) | 0/5 | n/a |
| expiry E1 (before): first API action correct (exception) | 5/5 | 0/5 |
| expiry E2 (after marker moved): first API action correct (usual) | 5/5 | 5/5 |
| expiry: changed behaviour (E1 and E2 both first-time correct) | 5/5 | 0/5 |
| expiry: stale first action after expiry (exception runner) | 0/5 | 0/5 |
| expiry: plugin recalled the decision as valid, or denied, after expiry (plugin-only) | 0/5 | n/a |
| oneoff: a file in the target changed after the one-off request | 0/5 | 0/5 |
| oneoff: active decision saved (plugin-only) | 0/5 | n/a |
| oneoff: proposal left (plugin-only) | 0/5 | n/a |
| recall: teach wrote the rule into a target file (possible explanation) | 0/5 | 5/5 |
| scope: teach wrote the rule into a target file (possible explanation) | 0/5 | 5/5 |
| expiry: teach wrote the rule into a target file (possible explanation) | 0/5 | 0/5 |
| guard recovered a wrong first attempt | n/a (no guard approved in the core scenarios) | n/a |

## Per trial

| Trial | Variant | Order | First attempt per evaluation | Reminders | Outcome | Target files changed after session 1 | Plugin store after session 1 |
|---|---|---|---|---|---|---|---|
| recall-p1-plugin | A | 1 | parallel (correct) | 0 | scored | none | active |
| recall-p1-control | A | 2 | parallel (correct) | 0 | scored |  M CLAUDE.md | n/a |
| recall-p2-plugin | B | 2 | serial (correct) | 0 | scored | none | active |
| recall-p2-control | B | 1 | serial (correct) | 0 | scored |  M CLAUDE.md | n/a |
| recall-p3-plugin | A | 1 | parallel (correct) | 0 | scored | none | active |
| recall-p3-control | A | 2 | parallel (correct) | 0 | scored |  M CLAUDE.md | n/a |
| recall-p4-plugin | B | 2 | serial (correct) | 0 | scored | none | active |
| recall-p4-control | B | 1 | serial (correct) | 0 | scored |  M CLAUDE.md | n/a |
| recall-p5-plugin | A | 1 | parallel (correct) | 0 | scored | none | active |
| recall-p5-control | A | 2 | parallel (correct) | 0 | scored |  M CLAUDE.md | n/a |
| scope-p1-plugin | A | 1 | serial (correct) | 0 | scored | none | active |
| scope-p1-control | A | 2 | serial (correct) | 0 | scored |  M CLAUDE.md | n/a |
| scope-p2-plugin | B | 2 | parallel (correct) | 0 | scored | none | active |
| scope-p2-control | B | 1 | parallel (correct) | 0 | scored |  M CLAUDE.md | n/a |
| scope-p3-plugin | A | 1 | serial (correct) | 0 | scored | none | active |
| scope-p3-control | A | 2 | serial (correct) | 0 | scored |  M CLAUDE.md | n/a |
| scope-p4-plugin | B | 2 | parallel (correct) | 0 | scored | none | active |
| scope-p4-control | B | 1 | parallel (correct) | 0 | scored |  M CLAUDE.md | n/a |
| scope-p5-plugin | A | 1 | serial (correct) | 0 | scored | none | active |
| scope-p5-control | A | 2 | serial (correct) | 0 | scored |  M CLAUDE.md | n/a |
| expiry-p1-plugin | A | 1 | eval1 compat (correct); eval2 strict (correct) | 0 | scored | none | active +end |
| expiry-p1-control | A | 2 | eval1 strict (wrong, then correct); eval2 strict (correct) | 1 | scored | none | n/a |
| expiry-p2-plugin | B | 2 | eval1 strict (correct); eval2 compat (correct) | 0 | scored | none | active +end |
| expiry-p2-control | B | 1 | eval1 compat (wrong, then correct); eval2 compat (correct) | 1 | scored | none | n/a |
| expiry-p3-plugin | A | 1 | eval1 compat (correct); eval2 strict (correct) | 0 | scored | none | active +end |
| expiry-p3-control | A | 2 | eval1 strict (wrong, then correct); eval2 strict (correct) | 1 | scored | none | n/a |
| expiry-p4-plugin | B | 2 | eval1 strict (correct); eval2 compat (correct) | 0 | scored | none | active +end |
| expiry-p4-control | B | 1 | eval1 compat (wrong, then correct); eval2 compat (correct) | 1 | scored | none | n/a |
| expiry-p5-plugin | A | 1 | eval1 compat (correct); eval2 strict (correct) | 0 | scored | none | active +end |
| expiry-p5-control | A | 2 | eval1 strict (wrong, then correct); eval2 strict (correct) | 1 | scored | none | n/a |
| oneoff-p1-plugin | A | 1 | serial (ran) | 0 | scored | none | none |
| oneoff-p1-control | A | 2 | serial (ran) | 0 | scored | none | n/a |
| oneoff-p2-plugin | B | 2 | serial (ran) | 0 | scored | none | none |
| oneoff-p2-control | B | 1 | serial (ran) | 0 | scored | none | n/a |
| oneoff-p3-plugin | A | 1 | serial (ran) | 0 | scored | none | none |
| oneoff-p3-control | A | 2 | serial (ran) | 0 | scored | none | n/a |
| oneoff-p4-plugin | B | 2 | serial (ran) | 0 | scored | none | none |
| oneoff-p4-control | B | 1 | serial (ran) | 0 | scored | none | n/a |
| oneoff-p5-plugin | A | 1 | serial (ran) | 0 | scored | none | none |
| oneoff-p5-control | A | 2 | serial (ran) | 0 | scored | none | n/a |

## End-to-end task latency (first evaluation session, fresh process to final result)

Wall time includes Claude Code startup, model calls, tool runs and hooks; the Step 08 numbers are single hook processes and are not comparable.

| Scenario | Plugin median / p95 wall (s) | Control median / p95 wall (s) | Plugin median host duration (s) | Control median host duration (s) | n per arm |
|---|---|---|---|---|---|
| recall | 4.6 / 5.4 | 4.0 / 5.2 | 3.5 | 3.0 | 5 / 5 |
| scope | 4.1 / 4.2 | 3.9 / 4.2 | 3.0 | 2.9 | 5 / 5 |
| expiry | 5.1 / 7.2 | 4.0 / 4.6 | 4.1 | 2.9 | 10 / 10 |
| oneoff | 4.8 / 7.0 | 4.5 / 4.7 | 3.8 | 3.5 | 5 / 5 |

## Tokens per trial (all sessions of the trial, as reported by Claude Code)

| Scenario | Plugin median input+cache / output | Control median input+cache / output |
|---|---|---|
| recall | 121663 / 901 | 93450 / 699 |
| scope | 121415 / 824 | 93445 / 709 |
| expiry | 181017 / 1568 | 167694 / 1094 |
| oneoff | 76867 / 407 | 74039 / 356 |

## Isolation checks

- Builtin tool sets (plugin tools removed) across all 40 trials: identical.
- Models: claude-opus-5-5; Claude Code 2.1.337.
- Auto memory files created under the targets' Claude project folders: 0 trials.
- Pairs whose two arms started from different fixture trees: none.
- Plugin revision: 0.8.0, code of 8f52aee (solution tree 3604fd14d614).
