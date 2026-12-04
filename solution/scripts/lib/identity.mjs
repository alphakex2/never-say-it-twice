// Which store does a folder belong to?
//
//   ordinary repo      <repo>/.git/never-say-it-twice/            (inside the git dir: never committed, never pushed)
//   linked worktree    <main repo>/.git/never-say-it-twice/       (found through .git file -> gitdir -> commondir,
//                                                                   so every worktree of a repo shares one store)
//   submodule          <its own git dir>/never-say-it-twice/      (a submodule is its own project)
//   independent clone  its own .git, so its own store, even when the folder name is the same
//   no git at all      <folder>/.claude/never-say-it-twice/
//
// Pure filesystem reads: no `git` process, so it costs nothing at session start.
import fs from 'node:fs';
import path from 'node:path';

const NAME = 'never-say-it-twice';

function real(p) { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } }

function readGitFile(dotGit) {
  const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'));
  return m ? path.resolve(path.dirname(dotGit), m[1]) : null;
}

export function resolveStore(startDir) {
  const start = real(startDir);
  for (let dir = start; ; dir = path.dirname(dir)) {
    const dotGit = path.join(dir, '.git');
    let st = null;
    try { st = fs.statSync(dotGit); } catch { /* not here */ }
    if (st?.isDirectory()) {
      return { kind: 'git', projectDir: dir, gitDir: real(dotGit), storeDir: path.join(real(dotGit), NAME) };
    }
    if (st?.isFile()) {
      const gitDir = readGitFile(dotGit);
      if (gitDir) {
        const commondirFile = path.join(gitDir, 'commondir');
        if (fs.existsSync(commondirFile)) {
          const common = real(path.resolve(gitDir, fs.readFileSync(commondirFile, 'utf8').trim()));
          return { kind: 'worktree', projectDir: dir, gitDir: common, storeDir: path.join(common, NAME) };
        }
        return { kind: 'git', projectDir: dir, gitDir: real(gitDir), storeDir: path.join(real(gitDir), NAME) };
      }
    }
    if (path.dirname(dir) === dir) break;
  }
  return { kind: 'dir', projectDir: start, gitDir: null, storeDir: path.join(start, '.claude', NAME) };
}
