// Fast static checks: syntax of every JS module + DOM-id contract between
// index.html and the client code + required files present.
// Exit code 1 on any failure. Run: npm run check
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (m) => { console.log('  FAIL  ' + m); failures++; };
const ok = (m) => console.log('  ok    ' + m);

console.log('Static checks:');
const jsFiles = [
  'client/src/data.js', 'client/src/models.js', 'client/src/world.js',
  'client/src/audio.js', 'client/src/net.js', 'client/src/game.js', 'client/src/main.js',
  'server/logic.js', 'server/server.js', 'tools/static-server.mjs', 'tools/check.mjs',
  'tools/logic.test.mjs', 'tools/multiplayer-test.mjs',
];
for (const f of jsFiles) {
  const p = path.join(ROOT, f);
  if (!fs.existsSync(p)) { fail('missing file: ' + f); continue; }
  try { execFileSync(process.execPath, ['--check', p], { stdio: 'pipe' }); ok('syntax: ' + f); }
  catch (e) { fail('syntax error in ' + f + ': ' + String(e.stderr || e.message).split('\n')[0]); }
}

// ES-module import/export sanity for client modules (node --check passes even
// with bad relative imports; resolve them textually here).
const clientSrc = path.join(ROOT, 'client/src');
for (const f of fs.readdirSync(clientSrc).filter(x => x.endsWith('.js'))) {
  const text = fs.readFileSync(path.join(clientSrc, f), 'utf8');
  for (const m of text.matchAll(/from\s+['"](\.[^'"]+)['"]|import\s+['"](\.[^'"]+)['"]/g)) {
    const rel = m[1] || m[2];
    const target = path.resolve(clientSrc, rel);
    if (!fs.existsSync(target)) fail(f + ' imports missing module: ' + rel);
  }
}
ok('relative imports resolve');

// DOM contract: every $('id') / getElementById in main.js exists in index.html
const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8');
const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
const mainJs = fs.readFileSync(path.join(clientSrc, 'main.js'), 'utf8');
const refs = new Set([...mainJs.matchAll(/\$\('([^']+)'\)/g)].map(m => m[1]));
for (const id of refs) if (!htmlIds.has(id)) fail('main.js references missing DOM id: #' + id);
ok('DOM ids referenced by main.js exist in index.html (' + refs.size + ' refs)');

// required shell assets
for (const f of ['client/index.html', 'client/styles/main.css', 'README.md', 'TESTING-REPORT.md']) {
  if (!fs.existsSync(path.join(ROOT, f))) fail('missing: ' + f); else ok('present: ' + f);
}
// import map + module entry preserved
if (!html.includes('three@0.160.0')) fail('index.html missing Three.js 0.160.0 import map');
else ok('Three.js 0.160.0 import map present');
if (!html.includes('src/main.js')) fail('index.html missing src/main.js entry');
else ok('module entry src/main.js present');
if (!html.includes('styles/main.css')) fail('index.html missing styles/main.css link');
else ok('stylesheet styles/main.css linked');

console.log(failures ? ('\nFAILED with ' + failures + ' problem(s).') : '\nAll static checks passed.');
process.exit(failures ? 1 : 0);
