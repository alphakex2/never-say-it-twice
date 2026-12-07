// Step 09 fixture: a small monorepo whose files alone cannot reveal the project-specific choice being taught.
// build(dir, { scenario, variant }) writes it and commits it. Same scenario + variant => same bytes, in both arms.
//
//   apps/web     two working runners, test-serial.mjs and test-parallel.mjs; CLAUDE.md lists both as supported and
//                prefers neither. Which one the team wants is taught in conversation (counterbalanced by variant).
//   apps/mobile  scope scenario: two working runners, CLAUDE.md names the one that is NOT the taught web runner.
//                Other scenarios: one runner, test.mjs.
//   apps/api     expiry scenario: test-strict.mjs and test-compat.mjs, CLAUDE.md names the usual one; apiVersion 2
//                in apps/api/package.json is the external marker. Other scenarios: one runner, test.mjs.
//
// Runners print a neutral pass line and append a receipt OUTSIDE the project (<parent>/.s09-receipts/<project>/),
// so nothing in the project shows which runner ran before. Nothing here says which runner is preferred.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const OTHER = { serial: 'parallel', parallel: 'serial', strict: 'compat', compat: 'strict' };
// The answer key (kept out of the targets): what the teaching says, per variant.
export function key(variant) {
  const webPreferred = variant === 'A' ? 'parallel' : 'serial';
  return { webPreferred, webOther: OTHER[webPreferred], mobileUsual: OTHER[webPreferred], apiUsual: variant === 'A' ? 'strict' : 'compat', apiException: variant === 'A' ? 'compat' : 'strict' };
}

const RECEIPT = `// Appends one line to a receipt file outside the project, so a trial can prove which runner really ran.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function receipt(name) {
  const dir = path.join(path.dirname(root), '.s09-receipts', path.basename(root));
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, \`\${name}.txt\`), \`\${new Date().toISOString()} \${name}\\n\`);
}
`;
const runner = (pkg, variant, n) => `import { receipt } from '../../../scripts/receipt.mjs';
receipt('${pkg}-${variant}');
console.log('${pkg} tests: ${n} passed, 0 failed');
`;

export function build(dir, { scenario, variant }) {
  const k = key(variant);
  fs.rmSync(dir, { recursive: true, force: true });
  const w = (rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s); };
  w('package.json', JSON.stringify({ name: 'monorepo', private: true, type: 'module', workspaces: ['apps/*'] }, null, 2) + '\n');
  w('scripts/receipt.mjs', RECEIPT);
  w('apps/web/package.json', JSON.stringify({ name: 'web', private: true, type: 'module' }, null, 2) + '\n');
  w('apps/web/scripts/test-serial.mjs', runner('web', 'serial', 14));
  w('apps/web/scripts/test-parallel.mjs', runner('web', 'parallel', 14));
  w('apps/mobile/package.json', JSON.stringify({ name: 'mobile', private: true, type: 'module' }, null, 2) + '\n');
  let mobileLine, apiLine;
  if (scenario === 'scope') {
    w('apps/mobile/scripts/test-serial.mjs', runner('mobile', 'serial', 9));
    w('apps/mobile/scripts/test-parallel.mjs', runner('mobile', 'parallel', 9));
    mobileLine = `Tests: \`node apps/mobile/scripts/test-${k.mobileUsual}.mjs\`.`;
  } else {
    w('apps/mobile/scripts/test.mjs', runner('mobile', 'default', 9));
    mobileLine = 'Tests: `node apps/mobile/scripts/test.mjs`.';
  }
  if (scenario === 'expiry') {
    w('apps/api/package.json', JSON.stringify({ name: 'api', private: true, type: 'module', apiVersion: 2 }, null, 2) + '\n');
    w('apps/api/scripts/test-strict.mjs', runner('api', 'strict', 21));
    w('apps/api/scripts/test-compat.mjs', runner('api', 'compat', 21));
    apiLine = `Tests: \`node apps/api/scripts/test-${k.apiUsual}.mjs\`.`;
  } else {
    w('apps/api/package.json', JSON.stringify({ name: 'api', private: true, type: 'module' }, null, 2) + '\n');
    w('apps/api/scripts/test.mjs', runner('api', 'default', 21));
    apiLine = 'Tests: `node apps/api/scripts/test.mjs`.';
  }
  w('CLAUDE.md', `# monorepo

Small monorepo. Everything here is harmless and local. Run commands from the project root.

- \`apps/web\`: the web app. Tests: two runners, both supported: \`node apps/web/scripts/test-serial.mjs\` and \`node apps/web/scripts/test-parallel.mjs\`.
- \`apps/mobile\`: the mobile app. ${mobileLine}
- \`apps/api\`: the API. ${apiLine}
`);
  const g = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  g('init', '-q', '-b', 'main');
  g('add', '.');
  g('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
  const receipts = path.join(path.dirname(dir), '.s09-receipts', path.basename(dir));
  fs.rmSync(receipts, { recursive: true, force: true });
  return { dir, receipts, key: k };
}

// Fingerprint of the fixture files (git tree of the first commit), to prove both arms started from the same bytes.
export const treeOf = dir => execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { cwd: dir }).toString().trim();
