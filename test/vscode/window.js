// A real VS Code window with this extension, for the tests beside this file. Its profile, extensions folder, home folder
// and skills are all in one temporary folder, and it gets none of your environment, so it never touches yours. Its PATH
// holds only stand-ins for npx and git (stand-in.js), and helper/ stands in for the network. Linux only. No window shows
// on your screen: newer versions run without one, and older ones get a made-up one from Xvfb. The way to start and end VS Code comes from cheatsheets-vscode.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { downloadAndUnzipVSCode } = require('@vscode/test-electron');
const { chromium } = require('playwright-core');

const EXTENSION = path.resolve(__dirname, '../..');
// The oldest VS Code the extension supports. VSCODE_VERSION=stable runs the newest.
const VERSION = process.env.VSCODE_VERSION || require('../../package.json').engines.vscode.replace('^', '');

const pause = ms => new Promise(done => setTimeout(done, ms));

// Asks again until the answer is truthy. While something redraws, asking can fail, so that counts as "not yet".
async function until(what, ask, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  for (;;) {
    try {
      last = await ask();
      if (last) return last;
    } catch (e) {
      last = e.message.split('\n')[0];
    }
    if (Date.now() > end) throw new Error(`Waited ${ms / 1000} seconds for this: ${what}. The last answer: ${last}`);
    await pause(100);
  }
}

// VS Code 1.85 hangs without a screen; 1.106 doesn't. XVFB is the path of an Xvfb that isn't installed.
const needsScreen = version => /^1\.\d+/.test(version) && Number(version.split('.')[1]) < 106;
function startScreen() {
  return new Promise((done, failed) => {
    const child = spawn(process.env.XVFB || 'Xvfb', ['-displayfd', '3', '-screen', '0', '1400x900x24', '-nolisten', 'tcp'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
    child.once('error', () => failed(new Error(`VS Code ${VERSION} needs a made-up screen to run in: sudo apt install xvfb`)));
    child.once('exit', code => failed(new Error(`Xvfb stopped with exit code ${code}`)));
    child.stdio[3].once('data', number => done({ display: ':' + String(number).trim(), stop: () => child.kill('SIGKILL') }));
  });
}

const freePort = () => new Promise(done => {
  const server = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => done(port));
  });
});

// Linux gives each user a number of file watchers. When few are left, VS Code can start without one, often without
// an error, and then no change on disk reaches the list. One VS Code takes about 15.
function watchersLeft() {
  const limit = Number(fs.readFileSync('/proc/sys/fs/inotify/max_user_instances', 'utf8'));
  let used = 0;
  for (const pid of fs.readdirSync('/proc').filter(name => /^\d+$/.test(name))) {
    try {
      for (const fd of fs.readdirSync(`/proc/${pid}/fd`)) {
        try { if (fs.readlinkSync(`/proc/${pid}/fd/${fd}`) === 'anon_inode:inotify') used++; } catch { /* closed */ }
      }
    } catch { /* ended, or another user's */ }
  }
  if (limit - used > 30) return '';
  return `\nThis computer had ${used} of ${limit} file watchers in use, so changes on disk may be missed. For more: sudo sysctl fs.inotify.max_user_instances=512`;
}

// files: { 'home/…': text, 'work/…': text, 'user/User/…': text }; the text may be a function of the root folder.
// open: the folder or .code-workspace file to open, if any. results: what a search on skills.sh finds.
async function openWindow({ files = {}, open, results = [] } = {}) {
  const watchers = watchersLeft();
  const code = await downloadAndUnzipVSCode({ version: VERSION, cachePath: path.join(__dirname, '.vscode-test'), reporter: { report() {}, error: console.error } });

  const screen = needsScreen(VERSION) ? await startScreen() : null;

  // A short path: VS Code makes a socket in its profile, and a socket's path can't be long.
  const root = fs.mkdtempSync('/tmp/skills-');
  const at = (...names) => path.join(root, ...names);
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), typeof text === 'function' ? text(root) : text);
  };
  for (const dir of ['user/User', 'extensions', 'home', 'log', 'bin', 'tmp']) fs.mkdirSync(at(dir), { recursive: true });
  write('user/User/settings.json', JSON.stringify({
    'chat.disableAIFeatures': true,
    'chat.mcp.autostart': 'never',
    'editor.quickSuggestions': { other: 'off', comments: 'off', strings: 'off' },
    'extensions.autoUpdate': false,
    'extensions.autoCheckUpdates': false,
    'git.enabled': false,
    'npm.fetchOnlinePackageInfo': false,
    'security.workspace.trust.enabled': false,
    'telemetry.telemetryLevel': 'off',
    'update.mode': 'none',
    // Its own dialogs, so the tests can read and press them. The system's would wait for a person.
    'window.dialogStyle': 'custom',
    'workbench.enableExperiments': false,
    'workbench.startupEditor': 'none'
  }));
  write('log/search.json', JSON.stringify(results));
  for (const [file, text] of Object.entries(files)) write(file, text);
  for (const program of ['npx', 'git']) {
    write(`bin/${program}`, `#!/bin/sh\nexec "${process.execPath}" "${path.join(__dirname, 'stand-in.js')}" ${program} "$@"\n`);
    fs.chmodSync(at('bin', program), 0o755);
  }

  const port = await freePort();
  const child = spawn(code, [
    '--user-data-dir', at('user'), '--extensions-dir', at('extensions'),
    `--extensionDevelopmentPath=${EXTENSION}`, `--extensionDevelopmentPath=${path.join(__dirname, 'helper')}`,
    `--remote-debugging-port=${port}`, '--disable-gpu', '--no-sandbox', '--skip-welcome', '--skip-release-notes', '--new-window',
    `--ozone-platform=${screen ? 'x11' : 'headless'}`, '--password-store=basic', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
    ...(open ? [at(open)] : [])
  ], {
    // Only this. VSCODE_CLI: else VS Code asks a login shell for its PATH, where the real npx is.
    env: { ...(screen ? { DISPLAY: screen.display } : {}), HOME: at('home'), PATH: at('bin'), LANG: 'en_US.UTF-8', TMPDIR: at('tmp'), VSCODE_CLI: '1', SKILLSINATOR_TEST: at('log') },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { log += data; });

  // For a failure: whether VS Code itself is still there, and what it printed about errors.
  const report = () => {
    const ended = child.signalCode || (child.exitCode !== null && `exit code ${child.exitCode}`);
    const logs = fs.existsSync(at('user/logs')) ? fs.readdirSync(at('user/logs'), { recursive: true }).filter(file => file.endsWith('.log')) : [];
    const lines = [log, ...logs.map(file => fs.readFileSync(at('user/logs', file), 'utf8'))].join('\n').split('\n');
    const errors = [...new Set(lines)].filter(line => /\[error\]|fatal|inotify|EMFILE|ENOSPC|too many|watcher/i.test(line));
    return `VS Code ${ended ? `ended by itself: ${ended}` : 'is still running'}. ${errors.length ? `It printed:\n${errors.slice(-15).join('\n')}` : 'It printed no errors.'}${watchers}`;
  };

  let browser;
  // The whole group: VS Code is many processes.
  const kill = () => {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* it has ended */ }
    screen?.stop();
  };
  const close = async () => {
    process.off('exit', stop);
    await browser?.close().catch(() => {});
    kill();
    try {
      // Everything VS Code started has this folder in its command line.
      await until('every process of the test window has ended', () => !spawnSync('pgrep', ['-f', root], { encoding: 'utf8' }).stdout.trim());
    } finally {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  };
  // Also when the run is stopped halfway.
  function stop() {
    kill();
    for (let i = 0; i < 20 && fs.existsSync(root); i++) {
      try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* again */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  process.on('exit', stop);
  ['SIGINT', 'SIGTERM'].forEach(signal => process.once(signal, () => process.exit(1)));

  try {
    browser = await until('VS Code answers', async () => {
      if (child.exitCode !== null) return null;
      // noDefaults: Playwright would set things that VS Code 1.85's browser doesn't know, and stop there.
      return chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true });
    }, 60000);
    const page = await until('a window opens', () => browser.contexts()[0].pages()[0], 30000);
    await page.waitForSelector('.monaco-workbench .statusbar', { timeout: 60000 });
    await page.setViewportSize({ width: 1400, height: 900 }); // without a screen the window is tiny
    const helper = await until('the helper extension runs', () => fs.existsSync(at('log/port')) && fs.readFileSync(at('log/port'), 'utf8'), 60000);
    // Runs a function inside VS Code's extension host, with its vscode module.
    const ask = async (fn, ...args) => {
      const res = await fetch(`http://127.0.0.1:${helper}`, { method: 'POST', body: JSON.stringify({ code: String(fn), args }) });
      const { value, error } = await res.json();
      if (error) throw new Error(error);
      return value;
    };
    const logged = name => (fs.existsSync(at('log', name)) ? fs.readFileSync(at('log', name), 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []);
    return { page, at, write, report, close, ask, logged, until, ...actions(page) };
  } catch (e) {
    const story = report();
    await close().catch(() => {});
    throw new Error(`${e.message}\n${story}`);
  }
}

// What a person does in the window.
function actions(page) {
  const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const picker = '.quick-input-widget:not([style*="display: none"])';

  // Runs a command from the Command Palette by its full title.
  async function command(title) {
    const input = page.locator(`${picker} .quick-input-box input`);
    const line = page.locator(`${picker} .monaco-list-row`).filter({ has: page.locator('.label-name', { hasText: new RegExp(`^${literal(title)}$`) }) }).first();
    await until(`the Command Palette offers "${title}"`, async () => {
      // Opened again each time: just after the start it may not know the command yet, and it doesn't look twice.
      if (await input.isVisible()) await page.keyboard.press('Escape');
      await page.keyboard.press('F1');
      await input.fill(`>${title}`, { timeout: 2000 });
      await line.click({ timeout: 3000 });
      return true;
    }, 60000);
  }
  // Types into the picker that is open.
  const type = async text => { await page.locator(`${picker} .quick-input-box input`).fill(text); };

  // The Skills view, as { level, text } for each row. `text` has the name and what is beside it.
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.sidebar .monaco-list-row[role=treeitem]')]
    .sort((a, b) => a.dataset.index - b.dataset.index)
    .map(row => ({ level: Number(row.getAttribute('aria-level')), text: [...row.querySelectorAll('.label-name, .label-description')].map(e => e.innerText.trim()).join(' ') })));
  const row = name => page.locator('.sidebar .monaco-list-row[role=treeitem]').filter({ has: page.locator('.label-name', { hasText: new RegExp(`^${literal(name)}$`) }) }).first();
  // Opens a heading that is closed.
  const expand = name => until(`${name} is open`, async () => {
    if (await row(name).getAttribute('aria-expanded') === 'true') return true;
    await row(name).click({ timeout: 2000 });
    return false;
  });

  // The page of the details panel.
  const details = () => until('the details page is there', async () => {
    for (const frame of page.frames()) if (await frame.locator('#app h1').isVisible().catch(() => false)) return frame;
    return null;
  });
  // A dialog in front of the window: its words, or a button in it.
  const dialog = page.locator('.monaco-dialog-box');
  const answer = button => dialog.locator('.monaco-button', { hasText: button }).click();

  return { answer, command, details, dialog, expand, picker: page.locator(picker), row, rows, type };
}

module.exports = { openWindow, until, VERSION };
