// What differs between Windows, macOS and Linux. Tests that need one of them
// are skipped on the others, and CI runs all three.
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cli = require('../src/cli');
const inventory = require('../src/inventory');
const mcp = require('../src/mcp');
const { reviewFolder } = require('../src/review');
const { zipSkill } = require('../src/claudezip');

const WINDOWS = process.platform === 'win32';
const onWindows = { skip: WINDOWS ? false : 'Windows only' };
// Spaces, accents and an "&", as a Windows account name can have.
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'José Núñez & Co ')));
test.after(() => fs.rmSync(base, { recursive: true, force: true }));
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const skillMd = name => `---\nname: ${name}\ndescription: Does ${name}.\n---\n`;
// As the skills CLI makes them: a junction on Windows, which needs no special rights.
const linkFolder = (to, at) => {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(to, at, WINDOWS ? 'junction' : 'dir');
};

test('a home folder with spaces and accents: skills, sources and MCP servers are found', () => {
  const home = path.join(base, 'home');
  write(path.join(home, '.claude/skills/one/SKILL.md'), skillMd('one'));
  write(path.join(home, '.agents/.skill-lock.json'), JSON.stringify({ skills: { one: { source: 'a/b' } } }));
  write(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { s: { command: 'npx' } } }));
  assert.deepStrictEqual(inventory.listSkills({ home, env: {} }).map(s => [s.name, s.source, s.folder]),
    [['one', 'a/b', path.join(home, '.claude', 'skills', 'one')]]);
  const { servers } = mcp.listServers({ home, env: {} });
  assert.deepStrictEqual(servers.map(s => s.name), ['s']);
  assert.strictEqual(mcp.tilde(servers[0].file, home), '~' + path.sep + '.claude.json');
});

test('Claude Code\'s own servers for a project are found, whatever way Windows writes the folder', () => {
  const find = (root, key) => mcp.settingsFiles({ home: base, env: {}, roots: [root] }).find(f => f.personal)
    .find({ projects: { [key]: { mcpServers: 'found' }, 'D:/other': {} } });
  assert.strictEqual(find('c:\\Users\\José\\app', 'C:/Users/José/app'), 'found');
  assert.strictEqual(find('c:\\Users\\me\\app', 'C:\\Users\\Me\\app'), 'found');
  assert.strictEqual(find('c:\\Users\\me\\app', 'C:/Users/me/app2'), undefined);
  // Elsewhere the case of a letter counts.
  assert.strictEqual(find('/home/me/app', '/home/me/App'), undefined);
  assert.strictEqual(find('/home/me/app', '/home/me/app'), 'found');
});

test('one skill listed twice, in other letters, is one skill', t => {
  const home = path.join(base, 'Letters');
  const other = path.join(base, 'letters');
  write(path.join(home, '.claude/skills/one/SKILL.md'), skillMd('one'));
  if (!fs.existsSync(other)) return t.skip('letters count on this disk');
  const skills = inventory.listSkills({ home, env: {} });
  const merged = inventory.mergeAgentListing(skills, [{ name: 'one', path: path.join(other, '.claude', 'skills', 'one'), source: '', agents: ['Claude Code', 'Cursor'] }], 'user');
  assert.deepStrictEqual(merged.map(s => s.agents), [['Claude Code', 'Cursor']]);
});

test('a link to a folder: an installed one is listed once, one inside a skill is not followed', () => {
  const home = path.join(base, 'links');
  const shared = path.join(home, '.agents', 'skills', 'shared');
  write(path.join(shared, 'SKILL.md'), skillMd('shared'));
  linkFolder(shared, path.join(home, '.claude', 'skills', 'shared'));
  const merged = inventory.mergeAgentListing(inventory.listSkills({ home, env: {} }),
    [{ name: 'shared', path: shared, source: '', agents: ['Claude Code', 'Codex'] }], 'user');
  assert.deepStrictEqual(merged.map(s => [s.name, s.agents]), [['shared', ['Claude Code', 'Codex']]]);

  write(path.join(base, 'private', 'notes.txt'), 'mine');
  const skill = path.join(base, 'with-link');
  write(path.join(skill, 'SKILL.md'), skillMd('with-link'));
  linkFolder(path.join(base, 'private'), path.join(skill, 'extra'));
  const review = reviewFolder(skill);
  assert.deepStrictEqual([review.symlinks, review.files.map(f => f.path)], [['extra'], ['extra', 'SKILL.md']]);
  assert.ok(!zipSkill(skill, 'with-link').includes('notes.txt'));
});

test('a program without an ending is named as code by what is in it, since Windows has no mark for it', () => {
  const dir = path.join(base, 'no-ending');
  write(path.join(dir, 'SKILL.md'), skillMd('no-ending'));
  write(path.join(dir, 'bin/setup'), '#!/bin/sh\necho hi\n');
  write(path.join(dir, 'bin/linux'), Buffer.from('7f454c4602010100', 'hex'));
  write(path.join(dir, 'bin/windows'), Buffer.from('4d5a900003000000', 'hex'));
  write(path.join(dir, 'notes'), '# Not code\n');
  assert.deepStrictEqual(reviewFolder(dir).codeFiles, ['bin/linux', 'bin/setup', 'bin/windows']);
});

test('the zip: / in every name, scripts can run, and an ordinary tool opens it', t => {
  const dir = path.join(base, 'zip me');
  write(path.join(dir, 'SKILL.md'), skillMd('zip-me'));
  write(path.join(dir, 'scripts/deep/run'), '#!/bin/sh\n');
  write(path.join(dir, 'références/é.md'), 'accents');
  if (!WINDOWS) fs.chmodSync(path.join(dir, 'scripts/deep/run'), 0o644); // as Windows would have it
  const zip = zipSkill(dir, 'zip-me', { platform: 'win32' });
  const names = [];
  const modes = {};
  for (let at = zip.indexOf('PK\x01\x02', 0, 'latin1'); at >= 0; at = zip.indexOf('PK\x01\x02', at + 46, 'latin1')) {
    const name = zip.toString('utf8', at + 46, at + 46 + zip.readUInt16LE(at + 28));
    names.push(name);
    modes[name] = (zip.readUInt32LE(at + 38) >>> 16 & 0o777).toString(8);
  }
  assert.deepStrictEqual(names.sort(), ['zip-me/', 'zip-me/SKILL.md', 'zip-me/références/', 'zip-me/références/é.md', 'zip-me/scripts/', 'zip-me/scripts/deep/', 'zip-me/scripts/deep/run']);
  assert.deepStrictEqual([modes['zip-me/scripts/deep/run'], modes['zip-me/SKILL.md']], ['755', '644']);

  const file = path.join(base, 'made.zip');
  const out = path.join(base, 'out');
  fs.writeFileSync(file, zip);
  fs.mkdirSync(out);
  // Windows and macOS come with a tar that reads zips; Linux has unzip or Python.
  const tar = WINDOWS ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  const tools = process.platform === 'linux' ? [['unzip', ['-q', file, '-d', out]], ['python3', ['-m', 'zipfile', '-e', file, out]]] : [[tar, ['-xf', file, '-C', out]]];
  const used = tools.map(([tool, args]) => spawnSync(tool, args, { encoding: 'utf8' })).find(r => !r.error);
  if (!used) return t.skip('no tool here opens a zip');
  assert.strictEqual(used.status, 0, used.stderr);
  assert.strictEqual(fs.readFileSync(path.join(out, 'zip-me', 'scripts', 'deep', 'run'), 'utf8'), '#!/bin/sh\n');
  assert.strictEqual(fs.readFileSync(path.join(out, 'zip-me', 'SKILL.md'), 'utf8'), skillMd('zip-me'));
});

// ---- npx on Windows -----------------------------------------------------------

// A stand-in npx.cmd that writes down what it was given.
function fakeNpx(dir, says) {
  write(path.join(dir, 'npx.cmd'), '@echo off\r\nnode "%~dp0npx-said.js" %*\r\n');
  write(path.join(dir, 'npx-said.js'), says);
}
async function withPath(dirs, run) {
  const before = process.env.PATH;
  process.env.PATH = [...dirs, path.dirname(process.execPath)].join(path.delimiter);
  try {
    return await run();
  } finally {
    process.env.PATH = before;
  }
}

test('npx on Windows: the one on the PATH, never one the project brings', onWindows, async () => {
  const good = path.join(base, 'Program Files (é)', 'nodejs');
  const project = path.join(base, 'project');
  fakeNpx(good, 'console.log(JSON.stringify(process.argv.slice(2)))');
  fakeNpx(project, 'console.log("the project\'s own")');
  write(path.join(project, 'node.cmd'), '@echo the project\'s own\r\n');
  const args = cli.addArgs({ source: 'a/b.c', skill: 'x:y_z', scope: 'user' });
  const res = await withPath([good], () => cli.run('npx', args, { cwd: project }));
  assert.strictEqual(res.code, 0, res.output);
  assert.deepStrictEqual(JSON.parse(res.stdout), args);
});

test('npx on Windows: nothing that a shell would read as a command reaches it', onWindows, async () => {
  const good = path.join(base, 'npx');
  fakeNpx(good, 'console.log("ran")');
  for (const bad of ['x&calc', 'x|more', 'x y', '%PATH%', 'x"y', 'x^y', 'x>f', '$(x)', 'x\ny', '']) {
    await assert.rejects(withPath([good], () => cli.run('npx', ['remove', bad])), /Not safe to run/, bad);
  }
});

test('npx on Windows: a missing one is a missing one, not a failed install', onWindows, async () => {
  const empty = path.join(base, 'empty');
  fs.mkdirSync(empty, { recursive: true });
  const before = process.env.PATH;
  process.env.PATH = ['.', '', empty].join(path.delimiter);
  try {
    await assert.rejects(cli.run('npx', ['ls']), e => e.code === 'ENOENT');
  } finally {
    process.env.PATH = before;
  }
});

test('npx on Windows: Cancel ends what it started too', onWindows, async () => {
  const good = path.join(base, 'slow');
  const mark = path.join(base, 'finished.txt');
  fakeNpx(good, `console.log('up'); setTimeout(() => require('fs').writeFileSync(${JSON.stringify(mark)}, ''), 4000)`);
  let stop;
  const token = { onCancellationRequested: fn => { stop = fn; return { dispose() {} }; } };
  const started = Date.now();
  const res = await withPath([good], () => cli.run('npx', ['add'], { token, onData: () => stop() }));
  assert.strictEqual(res.cancelled, true);
  assert.ok(Date.now() - started < 3500);
  await new Promise(r => setTimeout(r, 4500));
  assert.ok(!fs.existsSync(mark), 'it went on in the background');
});

test('downloading on Windows: long paths are allowed', onWindows, () => {
  assert.ok(cli.cloneArgs('a/b', 'C:\\x').includes('core.longpaths=true'));
});
