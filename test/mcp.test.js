// The MCP servers list, on made-up settings files with made-up secrets.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { vscode, state } = require('./vscode-mock');
const mcp = require('../src/mcp');

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-mcp-')));
test.after(() => fs.rmSync(base, { recursive: true, force: true }));
const home = path.join(base, 'home');
const root = path.join(base, 'app');
const user = path.join(base, 'Code/User');
fs.mkdirSync(home);
fs.mkdirSync(root);
require('./home')(home);
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.COPILOT_HOME;
const put = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
};
const FILES = {
  claude: path.join(home, '.claude.json'), copilot: path.join(home, '.copilot/mcp-config.json'), cursor: path.join(home, '.cursor/mcp.json'),
  code: path.join(user, 'mcp.json'), shared: path.join(root, '.mcp.json'), codeProject: path.join(root, '.vscode/mcp.json'), cursorProject: path.join(root, '.cursor/mcp.json')
};
const clear = () => Object.values(FILES).forEach(f => fs.rmSync(f, { recursive: true, force: true }));
const list = (more = {}) => mcp.listServers({ home, env: {}, roots: [root], codeUserDir: user, ...more });
const one = settings => {
  clear();
  put(FILES.cursor, { mcpServers: { s: settings } });
  return list().servers[0];
};

test('servers from every documented file, each with its app and scope', () => {
  clear();
  put(FILES.claude, { mcpServers: { a: { command: 'npx' } }, projects: { [root]: { mcpServers: { b: { url: 'https://b.example/mcp' } } }, '/other': { mcpServers: { no: { command: 'x' } } } } });
  put(FILES.code, { servers: { c: { command: 'node' } }, mcpServers: { no: { command: 'x' } } });
  put(FILES.copilot, { mcpServers: { d: { command: 'uvx' } } });
  put(FILES.cursor, { mcpServers: { e: { url: 'http://localhost:3000/mcp' } } });
  put(FILES.shared, { mcpServers: { f: { command: '/usr/bin/python3' } } });
  put(FILES.codeProject, { servers: { g: { type: 'http', url: 'https://g.example' } } });
  put(FILES.cursorProject, { mcpServers: { h: {} } });
  const { servers, notes, missing } = list();
  assert.deepStrictEqual(servers.map(s => [s.name, s.app, s.scope, s.personal, s.runs, s.target]), [
    ['a', 'Claude Code', 'user', false, 'here', 'npx'],
    ['b', 'Claude Code', 'project', true, 'web', 'b.example'],
    ['c', 'VS Code', 'user', false, 'here', 'node'],
    ['d', 'VS Code (Copilot)', 'user', false, 'here', 'uvx'],
    ['e', 'Cursor', 'user', false, 'local-address', 'localhost:3000'],
    ['f', 'Claude Code, VS Code (Copilot)', 'project', false, 'here', 'python3'],
    ['g', 'VS Code', 'project', false, 'web', 'g.example'],
    ['h', 'Cursor', 'project', false, 'unknown', null]
  ]);
  assert.deepStrictEqual([notes, missing], [[], 0]);
});

test('CLAUDE_CONFIG_DIR and COPILOT_HOME move their files', () => {
  const files = mcp.settingsFiles({ home, env: { CLAUDE_CONFIG_DIR: '/c', COPILOT_HOME: '/p' } }).map(f => f.file);
  assert.deepStrictEqual(files, [path.join('/c', '.claude.json'), path.join('/p', 'mcp-config.json'), FILES.cursor]);
});

test('comments and extra commas are read, and text inside quotes is kept', () => {
  assert.deepStrictEqual(mcp.parseSettings('\ufeff// a\n{"a": "x // y, }", /* b */ "u": "https://e.example", "q": "\\"", "l": [1, 2, ], }'),
    { a: 'x // y, }', u: 'https://e.example', q: '"', l: [1, 2] });
  assert.throws(() => mcp.parseSettings('{"a": '));
  const start = process.cpuUsage(); // not the clock: it runs on while the computer is busy with something else
  for (const piece of ['/*', '"', '\\"', ',', ', ', '//', '{']) assert.throws(() => mcp.parseSettings('{' + piece.repeat(500000)));
  const { user, system } = process.cpuUsage(start);
  assert.ok(user + system < 5000e3, (user + system) / 1e3 + ' ms');
});

test('missing, broken, huge and odd files give a note, and the others still load', () => {
  clear();
  put(FILES.claude, { mcpServers: { ok: { command: 'npx' } } });
  put(FILES.code, '{"servers": {"x": {"env": {"K": "hunter2-made-up"}}');
  put(FILES.copilot, '[]');
  put(FILES.shared, { mcpServers: ['hunter2-made-up'] });
  fs.mkdirSync(FILES.codeProject, { recursive: true });
  put(FILES.cursor, '');
  fs.truncateSync(FILES.cursor, mcp.MAX_BYTES + 1);
  const { servers, notes, missing } = list();
  assert.deepStrictEqual(servers.map(s => s.name), ['ok']);
  assert.deepStrictEqual(notes.map(n => [path.relative(base, n.file).split(path.sep).join('/'), n.text]), [
    ['Code/User/mcp.json', "isn't valid JSON"],
    ['home/.copilot/mcp-config.json', "isn't in the expected form"],
    ['home/.cursor/mcp.json', 'is over 10 MB, so it was skipped'],
    ['app/.mcp.json', "has a server list that isn't in the expected form"],
    ['app/.vscode/mcp.json', "isn't a file"]
  ]);
  assert.strictEqual(missing, 1);
  put(FILES.claude, { mcpServers: Object.fromEntries(Array.from({ length: 250 }, (_, i) => ['s' + i, null])) });
  assert.strictEqual(list().servers.length, 200);
  assert.match(list().notes[0].text, /250 servers; the first 200/);
});

test('ordinary names, programs and hosts are shown', () => {
  clear();
  const names = ['github', 'key-value-store-server', 'basic-memory-server', '@upstash/context7', 'io.github.someone/thing', 'Süd Karte', 'a'.repeat(30)];
  put(FILES.cursor, { mcpServers: Object.fromEntries(names.map(n => [n, {}])) });
  assert.deepStrictEqual(list().servers.map(s => s.name).sort(), [...names].sort());
  assert.strictEqual(one({ command: 'C:\\Program Files\\nodejs\\npx.cmd' }).target, 'npx.cmd');
  assert.strictEqual(one({ url: 'https://server.example/@owner/name/mcp' }).target, 'server.example');
  assert.strictEqual(one({ url: 'unix:///run/x.sock' }).runs, 'local-address');
  assert.deepStrictEqual(one({ command: 'x', env: { GITHUB_TOKEN: 'v', AWS_S3_BUCKET: 'v' } }).vars, ['GITHUB_TOKEN', 'AWS_S3_BUCKET']);
});

// Made-up secrets, one in every place a settings file could hold one. Each has
// "Zq7" in it, so any part that gets out is seen.
const S = n => `sk-Zq7${String(n).padStart(3, '0')}kd83hf73hs92kq`;
const LEAKY = {
  args: { command: 'npx', args: ['--api-key', S(1), `--key=${S(2)}`, `postgres://u:${S(3)}@db.example/x`] },
  env: { command: 'npx', env: { API_KEY: S(4), [S(5)]: 'x', ghp_Zq7aaaaaaaaaaaaaaaa1: 'x' }, envFile: S(6), cwd: '/' + S(7) },
  envlist: { command: 'npx', env: ['API_KEY=' + S(8)] },
  line1: { command: `API_KEY=${S(9)} npx thing` },
  line2: { command: `npx thing --key ${S(10)}` },
  line3: { command: `npx thing --key a/Zq7` },
  line4: { command: `/opt/${S(11)}/bin/tool` },
  line5: { command: S(12) },
  headers: { url: 'https://h.example/mcp', headers: { Authorization: 'Bearer ' + S(13), [S(14)]: 'x' } },
  userinfo: { url: `https://user:${S(15)}@h.example/${S(16)}/mcp?key=${S(17)}#${S(18)}` },
  slash: { url: `https://Zq7a/b@h.example/mcp` },
  noscheme: { url: `Zq7user:Zq7pass@h.example/mcp` },
  odd: { url: `zq7:Zq7pass` },
  host: { url: `https://zq7a8f7e6d5c4b3a2918.h.example/mcp` },
  variable: { url: 'https://${HOST:-Zq7.example}/mcp' },
  oauth: { type: 'http', url: 'https://h.example', oauth: { clientSecret: S(19) }, auth: { CLIENT_SECRET: S(20) } },
  types: { type: S(21), command: { x: S(22) }, url: [S(23)] },
  unix: { url: 'unix:///' + S(24) },
  [S(25)]: { command: 'npx' },
  ['https://x:Zq7@h.example']: { command: 'npx' },
  ['TOKEN=Zq7']: { command: 'npx' }
};
const noSecret = (what, value) => assert.doesNotMatch(JSON.stringify(value), /zq7/i, what);

test('no secret is in what the reader returns', () => {
  clear();
  put(FILES.cursor, { mcpServers: LEAKY, inputs: [S(30)] });
  put(FILES.code, `{"servers": {"x": ${S(31)}}}`);
  const found = list();
  assert.strictEqual(found.servers.length, Object.keys(LEAKY).length);
  noSecret('list', found);
  assert.ok(found.servers.some(s => s.target === 'h.example'));
  assert.ok(found.servers.some(s => s.target === '….h.example'));
});

// ---- In the Skills view ----

const wait = ms => new Promise(done => setTimeout(done, ms));
const cli = [];
require('../src/cli').run = async (...a) => { cli.push(a); return { code: 0, stdout: '[]', output: '' }; };
const setting = on => { state.settings['skillsinator.showMcpServers'] = on; state.on.config({ affectsConfiguration: k => k === 'skillsinator.showMcpServers' }); };
const text = item => JSON.stringify([item.label, item.description, item.tooltip, item.accessibilityInformation, item.id]);

test('the group: folded, safe, follows the files, off by setting, gone when empty', async () => {
  clear();
  put(FILES.cursor, { mcpServers: LEAKY });
  put(FILES.claude, { mcpServers: { zed: { command: 'npx', args: [S(40)], env: { API_KEY: S(41) } } }, projects: { [root]: { mcpServers: { local: { url: 'https://l.example' } } } } });
  put(FILES.codeProject, `{"servers": ${S(42)}`);
  const before = Object.values(FILES).filter(f => fs.existsSync(f)).map(f => [f, fs.readFileSync(f, 'utf8'), fs.statSync(f).mtimeMs]);
  state.trusted = false; // Restricted Mode
  state.workspaceFolders = [{ uri: { fsPath: root, scheme: 'file' } }];
  const { tree } = require('../src/extension').activate({
    subscriptions: [], extensionUri: { fsPath: path.join(__dirname, '..') }, globalStorageUri: { fsPath: path.join(user, 'globalStorage/owencorpening.oat-skillsinator') }
  });
  const group = () => tree.getChildren().find(e => e.kind === 'mcp');
  const top = tree.getTreeItem(group());
  assert.deepStrictEqual([top.label, top.collapsibleState, top.description], ['MCP servers', vscode.TreeItemCollapsibleState.Collapsed, String(Object.keys(LEAKY).length + 2)]);
  assert.strictEqual(tree.getChildren().at(-1).kind, 'mcp');

  const items = () => tree.getChildren(group()).map(e => tree.getTreeItem(e));
  items().forEach(i => noSecret('tree item', text(i)));
  assert.strictEqual(new Set(items().map(i => i.id)).size, items().length, 'ids are unique');
  const zed = items().find(i => i.label === 'zed');
  assert.strictEqual(zed.description, 'Claude Code  ·  All projects  ·  this computer');
  const plain = zed.tooltip.value.replace(/\\([^A-Za-z0-9\s])/g, '$1');
  for (const part of ['Runs on this computer: npx', 'For all projects', 'Used by Claude Code', `Set in ~${path.sep}.claude.json`, 'Environment variables: API_KEY']) assert.ok(plain.includes(part), part);
  assert.match(items().find(i => i.label === 'local').tooltip.value, /For this project, only for you/);
  assert.strictEqual(items().at(-1).label, ".vscode/mcp.json isn't valid JSON");
  noSecret('log', state.log);
  noSecret('messages', state.messages);
  assert.ok(state.log.some(l => /MCP servers: \d+ listed/.test(l)));

  // Clicking opens the file; nothing was changed.
  const { command, arguments: args } = zed.command;
  await state.commands[command](...args);
  assert.strictEqual(state.opened.at(-1).uri.fsPath, FILES.claude);
  assert.deepStrictEqual(before, before.map(([f]) => [f, fs.readFileSync(f, 'utf8'), fs.statSync(f).mtimeMs]));
  assert.deepStrictEqual(tree.getParent({ kind: 'server' }), { kind: 'mcp' });

  // A change to a settings file updates the list and doesn't run the skills CLI.
  await wait(20);
  const runs = cli.length;
  put(FILES.claude, { mcpServers: { newer: { command: 'npx' } } });
  state.watchers.filter(w => w.file === FILES.claude).forEach(w => w.fire());
  await wait(400);
  assert.ok(items().some(i => i.label === 'newer'));
  assert.ok(!items().some(i => i.label === 'zed'));
  assert.strictEqual(cli.length, runs);
  assert.ok(cli.every(([cmd]) => cmd === 'npx'), 'only the skills CLI ever runs');

  setting(false);
  assert.strictEqual(group(), undefined);
  assert.ok(!state.watchers.some(w => w.file === FILES.claude), 'off: the files are not watched');
  setting(true);
  assert.ok(group());

  // No servers: no group, and the skills groups are still there. The note is in the output.
  clear();
  put(FILES.cursor, '{broken');
  state.commands['skillsinator.refresh']();
  assert.strictEqual(group(), undefined);
  assert.ok(tree.getChildren().some(e => e.kind === 'group'));
  assert.match(state.log.at(-1), /mcp\.json isn't valid JSON/);
});
