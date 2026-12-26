// npm run test:vscode: the tests in the oldest VS Code the extension supports and in the current one, one after the other,
// as each takes about a gigabyte of memory. VSCODE_VERSION=1.106.0 runs only that one.
const { spawnSync } = require('child_process');
const path = require('path');

if (process.platform !== 'linux') {
  console.error('These tests run on Linux only. GitHub runs them for each pull request.');
  process.exit(1);
}
const oldest = require('../../package.json').engines.vscode.replace('^', '');
const versions = process.env.VSCODE_VERSION ? [process.env.VSCODE_VERSION] : [oldest, 'stable'];
let failed = false;
for (const VSCODE_VERSION of versions) {
  const run = spawnSync(process.execPath, ['--test', path.join(__dirname, 'skillsinator.test.js')], { stdio: 'inherit', env: { ...process.env, VSCODE_VERSION } });
  if (run.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
