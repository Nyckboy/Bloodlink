// Fails CI if any JavaScript file (any service, the shared toolkit or the browser app) has a syntax error.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return ['node_modules', 'data'].includes(e.name) ? [] : walk(full);
    return e.name.endsWith('.js') ? [full] : [];
  });
}

const files = ['shared', 'services', 'tests', 'scripts'].flatMap(d => walk(path.join(__dirname, '..', d)));
let failed = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (err) {
    failed++;
    console.error(`✗ ${path.relative(process.cwd(), f)}\n${err.stderr}`);
  }
}
console.log(`${files.length - failed}/${files.length} files OK`);
process.exit(failed ? 1 : 0);
