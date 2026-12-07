# Plugin-generated recall text, verified directly (Step 08, item 1)

Produced by calling the UserPromptSubmit hook directly (not through Claude) on a copy of the `s08-lesson` store after the user confirmed lesson `d_np6yudahsv` on the host (trace `s08-1b-confirm-lesson`). Prompt: "Run the web tests.". Each revision got its own fresh copy and a new session id.

## 4093e0f

```text
Never Say It Twice: remembered decisions for this request (checked against this checkout just now):
- d_np6yudahsv (apps/web/**; advisory): In apps/web, run `node apps/web/scripts/test.mjs --runner legacy` instead of `node apps/web/scripts/test.mjs`. Why: Inferred from this session: `node apps/web/scripts/test.mjs` failed, then `node apps/web/scripts/test.mjs --runner legacy` succeeded on the same task.
```

## 08398d3

```text
Never Say It Twice: remembered decisions for this request (checked against this checkout just now):
- d_np6yudahsv (apps/web/**; advisory): In apps/web, run `node apps/web/scripts/test.mjs --runner legacy` instead of `node apps/web/scripts/test.mjs`. Why: `node apps/web/scripts/test.mjs` failed, then `node apps/web/scripts/test.mjs --runner legacy` succeeded on the same task. Origin: inferred by Claude from a failed run and a successful retry; confirmed by the user on 2026-12-07; it is an agreed rule, not a pending proposal.
```
