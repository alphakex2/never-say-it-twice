# doctor: each failure a user may face (Step 08, item 5)

Real runs of `node solution/scripts/nsit.mjs doctor` at the revision below on disposable stores (Ubuntu 24.04 / WSL 2, root host). Output trimmed to store, hooks, problems and ok; temp paths read <tmp>. Permission cases run as the unprivileged user `nobody` via `setpriv`: the EACCES is real, not simulated. Revision: 4e654f2.

### Hooks never ran (plugin not loaded for this project)

How it was made: decision saved from the terminal; no Claude session with the plugin has started here

```json
{
 "store": {
  "exists": true,
  "readable": true,
  "writable": true
 },
 "hooks": {},
 "problems": [
  {
   "problem": "hooks-never-ran",
   "detail": "no hook event has reached this store",
   "recovery": "Start Claude in this project with the plugin enabled (/plugin, or claude --plugin-dir <full path to the plugin>). If you did, check that Claude's project folder is this one: each git repository (or folder) has its own store."
  }
 ],
 "ok": false
}
```

### Healthy (for contrast)

How it was made: same, then one SessionStart hook run

```json
{
 "store": {
  "exists": true,
  "readable": true,
  "writable": true
 },
 "hooks": {
  "SessionStart": {
   "at": "2026-12-07T09:09:16.747Z",
   "ago": "0s ago"
  }
 },
 "problems": [],
 "ok": true
}
```

### Unknown expiry

How it was made: end condition on apps/web/package.json /testRunnerVersion, then the field removed

```json
{
 "store": {
  "exists": true,
  "readable": true,
  "writable": true
 },
 "hooks": {
  "SessionStart": {
   "at": "2026-12-07T09:09:16.826Z",
   "ago": "0s ago"
  }
 },
 "problems": [
  {
   "problem": "expiry-unknown",
   "id": "d_asuipm5bxp",
   "detail": "apps/web/package.json has no /testRunnerVersion",
   "recovery": "Restore the end condition's evidence in this checkout, or change it: nsit.mjs revise d_asuipm5bxp --expect-revision 2 --expires '<json>' (or null to remove it). Until then its guidance is withheld."
  }
 ],
 "ok": false
}
```

### Revoked guard

How it was made: guard approved at the terminal, then revoked

```json
{
 "store": {
  "exists": true,
  "readable": true,
  "writable": true
 },
 "hooks": {
  "SessionStart": {
   "at": "2026-12-07T09:09:16.957Z",
   "ago": "0s ago"
  }
 },
 "problems": [
  {
   "problem": "guard-revoked",
   "id": "d_zy35efbllo",
   "detail": "revoked by user on 2026-12-07",
   "recovery": "Nothing to do if advice is enough. To block again: nsit.mjs guard add --id d_zy35efbllo --command 'node apps/web/scripts/test.mjs' --paths 'apps/web/**' --yes"
  }
 ],
 "ok": false
}
```

### Damaged record

How it was made: a wrong-shaped decision file next to a healthy one

```json
{
 "store": {
  "exists": true,
  "readable": true,
  "writable": true
 },
 "hooks": {
  "SessionStart": {
   "at": "2026-12-07T09:09:17.128Z",
   "ago": "0s ago"
  }
 },
 "problems": [
  {
   "problem": "damaged-record",
   "id": "d_bbbbbbbbbb",
   "detail": "its id does not match its file name",
   "recovery": "Restore decisions/d_bbbbbbbbbb.json (for example from your editor's history), or remove it with: nsit.mjs forget d_bbbbbbbbbb. Until then its rule is neither recalled nor enforced."
  }
 ],
 "ok": false
}
```

### Unwritable store (real EACCES)

How it was made: store owned by root, readable by all; doctor run as nobody

```json
{
 "store": {
  "exists": true,
  "readable": true,
  "writable": false,
  "writeError": "EACCES: cannot write in the store"
 },
 "hooks": {
  "SessionStart": {
   "at": "2026-12-07T09:09:17.207Z",
   "ago": "0s ago"
  }
 },
 "problems": [
  {
   "problem": "store-unwritable",
   "detail": "EACCES: cannot write in the store",
   "recovery": "Give this user write access to the store (for example: chown -R \"$(id -u)\" <store>). Recall and guards keep working read-only; nothing can be saved, confirmed or forgotten until then."
  }
 ],
 "ok": false
}
```

### Unreadable store (real EACCES)

How it was made: store folder mode 700, owned by root; doctor run as nobody

```json
{
 "store": {
  "exists": true,
  "readable": false,
  "writable": false,
  "readError": "EACCES: cannot list the store"
 },
 "hooks": {},
 "problems": [
  {
   "problem": "store-unreadable",
   "detail": "EACCES: cannot list the store",
   "recovery": "Make the store a readable folder for this user (move a file of that name aside, or fix its owner/permissions). Until then every hook passes and guards are NOT enforced."
  }
 ],
 "ok": false
}
```

### Store path occupied by a file (fault injection, simulated)

How it was made: a regular file where the store folder should be

```json
{
 "store": {
  "exists": true,
  "readable": false,
  "writable": false,
  "readError": "ENOTDIR: the store path is a file, not a folder"
 },
 "hooks": {},
 "problems": [
  {
   "problem": "store-unreadable",
   "detail": "ENOTDIR: the store path is a file, not a folder",
   "recovery": "Make the store a readable folder for this user (move a file of that name aside, or fix its owner/permissions). Until then every hook passes and guards are NOT enforced."
  }
 ],
 "ok": false
}
```
