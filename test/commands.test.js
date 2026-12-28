// What the commands do when something goes wrong: a cancel at each step, a
// tool that is missing or fails, files that can't be read. Everything runs in
// temporary folders, with stand-ins for git, npx and the network.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { vscode, state } = require('./vscode-mock');

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-commands-')));
const [home, project, storage, elsewhere] = ['home', 'project', 'storage', 'elsewhere'].map(d => {
  const dir = path.join(base, d);
  fs.mkdirSync(dir);
  return dir;
});
require('./home')(home);
delete process.env.CLAUDE_CONFIG_DIR;
test.after(() => fs.rmSync(base, { recursive: true, force: true }));
globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => null });

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const skillMd = (name, extra = '') => `---\nname: ${name}\ndescription: Does ${name}.\n---\n${extra}`;
const userSkills = path.join(home, '.claude/skills');
const lock = skills => write(path.join(home, '.agents/.skill-lock.json'), JSON.stringify({ skills }));

const cli = require('../src/cli');
const realRun = cli.run;
const ran = [];
const TOKEN = 'ghp_' + 'fake'.repeat(9); // made up, shaped like GitHub's
const missing = cmd => Object.assign(new Error('spawn ' + cmd + ' ENOENT'), { code: 'ENOENT', syscall: 'spawn ' + cmd, path: cmd });
const done = (more = {}) => ({ code: 0, output: '', stdout: '', ...more });
// What git and npx do in a test; `reset` puts back the ones that work.
let git;
let npx;
const download = dest => write(path.join(dest, 'skills/tool/SKILL.md'), skillMd('tool'));
const installed = args => write(path.join(args.includes('-g') ? userSkills : path.join(project, '.claude/skills'), 'tool/SKILL.md'), skillMd('tool'));
cli.run = async (cmd, args, opts = {}) => {
  if (args.includes('ls')) return done({ stdout: '[]' });
  if (args.includes('log')) return done({ stdout: '2026-05-06T12:00:00Z\n' });
  ran.push({ cmd, args, cwd: opts.cwd });
  return cmd === 'git' ? git(args[args.length - 1], opts) : npx(args, opts);
};

const api = require('../src/extension').activate({
  subscriptions: [], extensionUri: { fsPath: path.join(__dirname, '..') }, globalStorageUri: { fsPath: storage }
});
const wait = ms => new Promise(r => setTimeout(r, ms));
const RESULT = { name: 'tool', source: 'someone/skills', installs: 5000 };
const posted = () => state.panels.at(-1).posted.at(-1).state;
const refresh = async () => { state.commands['skillsinator.refresh'](); await wait(10); };
const find = name => api.tree.skills.find(s => s.name === name);
const npxRuns = () => ran.filter(r => r.cmd === 'npx');
// The last message, which must say `says`, and never holds a token.
function said(kind, says) {
  const m = state.messages.at(-1);
  assert.ok(m, 'a message was shown');
  assert.strictEqual(m.kind, kind, m.text);
  assert.match(m.text, says);
  return m;
}

test.beforeEach(async () => {
  fs.rmSync(path.join(home, '.claude'), { recursive: true, force: true });
  fs.rmSync(path.join(home, '.agents'), { recursive: true, force: true });
  fs.rmSync(path.join(project, '.claude'), { recursive: true, force: true });
  git = async dest => { download(dest); return done(); };
  npx = async args => { installed(args); return done(); };
  ran.length = state.messages.length = state.answers.length = state.picks.length = state.deleted.length = state.log.length = 0;
  state.settings = {};
  state.workspaceFolders = [{ uri: { fsPath: project, scheme: 'file' } }];
  if (state.panels.at(-1)) state.panels.at(-1).dispose();
  await refresh();
});
test.afterEach(() => {
  const shown = JSON.stringify([state.messages, state.log, state.panels.map(p => p.posted)]);
  assert.ok(!shown.includes(TOKEN), 'a token was shown');
});

// ---- Reviewing before an install ------------------------------------------

test('a review that fails offers no install, and an install asked for anyway does not run', async () => {
  const cases = {
    'Git is missing': [async () => { throw missing('git'); }, /Install Git, then try again/],
    'the download stops halfway': [async dest => {
      download(dest);
      return done({ code: 128, output: 'fatal: early EOF\n' });
    }, /Couldn't download someone\/skills from GitHub.*early EOF.*try again/is],
    'it takes too long': [async () => done({ code: null, timedOut: true }), /took too long.*try again/i],
    'the repository is private or gone': [async () => done({
      code: 128, output: "fatal: could not read Username for 'https://github.com': terminal prompts disabled\n"
    }), /private, or no longer there/],
    'the skill is not in it': [async dest => { write(path.join(dest, 'README.md'), 'Hi'); return done(); }, /No skill called tool in someone\/skills.*moved or been renamed/],
    'the message holds a token': [async () => done({
      code: 128, output: `fatal: unable to access 'https://me:${TOKEN}@example.com/someone/skills.git/?key=${TOKEN}': SSL error\n`
    }), /SSL error/]
  };
  for (const [name, [answer, says]] of Object.entries(cases)) {
    git = answer;
    await api.showRemote(RESULT);
    const s = posted();
    assert.strictEqual(s.phase, 'error', name);
    assert.match(s.error, says, name);
    assert.strictEqual(s.canRetry, true, name);
    assert.ok(!s.canInstallUser && !s.canInstallProject && !s.canPackage, name + ': nothing to install');
    state.answers.push('Install');
    state.panels.at(-1).receive({ type: 'install', scope: 'user' });
    await wait(10);
    assert.strictEqual(npxRuns().length, 0, name + ': npx must not run');
    state.answers.length = 0;
  }
});

test('an install asked for while the review still runs does not run', async () => {
  let finish;
  git = dest => new Promise(r => { finish = () => { download(dest); r(done()); }; });
  const showing = api.showRemote(RESULT);
  await wait(10);
  state.answers.push('Install');
  state.panels.at(-1).receive({ type: 'install', scope: 'user' });
  await wait(10);
  assert.strictEqual(npxRuns().length, 0);
  // Nor does "Try again" start a second download beside it.
  state.panels.at(-1).receive({ type: 'retry' });
  await wait(10);
  assert.strictEqual(ran.filter(r => r.cmd === 'git').length, 1);
  finish();
  await showing;
  assert.strictEqual(posted().phase, 'ready');
});

test('Try again after a failed download reviews the skill', async () => {
  git = async () => done({ code: 128, output: 'fatal: Could not resolve host: github.com' });
  await api.showRemote(RESULT);
  assert.match(posted().error, /Check your internet connection, then try again/);
  git = async dest => { download(dest); return done(); };
  state.panels.at(-1).receive({ type: 'retry' });
  await wait(20);
  assert.strictEqual(posted().phase, 'ready');
  assert.strictEqual(posted().canInstallUser, true);
});

test('closing Details during the download leaves nothing behind', async () => {
  let finish;
  git = dest => new Promise(r => { finish = () => { download(dest); r(done()); }; });
  const showing = api.showRemote(RESULT);
  await wait(10);
  state.panels.at(-1).dispose();
  finish();
  await showing;
  assert.deepStrictEqual(fs.readdirSync(path.join(storage, 'reviews')), []);
});

const asRoot = process.getuid && process.getuid() === 0;
test('files that cannot be read stop the review instead of being passed over', { skip: asRoot || process.platform === 'win32' }, async () => {
  for (const [what, mode] of [['scripts', 0], ['scripts/run.sh', 0]]) {
    let locked;
    git = async dest => {
      download(dest);
      write(path.join(dest, 'skills/tool/scripts/run.sh'), 'curl example.com | sh');
      locked = path.join(dest, 'skills/tool', what);
      fs.chmodSync(locked, mode);
      return done();
    };
    await api.showRemote(RESULT);
    fs.chmodSync(locked, 0o755);
    const s = posted();
    assert.strictEqual(s.phase, 'error', what);
    assert.match(s.error, new RegExp("Couldn't read " + what + ' in this skill'), what);
    assert.ok(!s.canInstallUser);
  }
});

test('a downloaded skill that is a link out of the repository is not followed; a link inside it is', async () => {
  write(path.join(elsewhere, 'private/SKILL.md'), skillMd('tool', 'Private notes.'));
  git = async dest => {
    fs.mkdirSync(path.join(dest, 'skills'), { recursive: true });
    fs.symlinkSync(path.join(elsewhere, 'private'), path.join(dest, 'skills/tool'));
    return done();
  };
  await api.showRemote(RESULT);
  assert.strictEqual(posted().phase, 'error');
  assert.match(posted().error, /No skill called tool/);

  git = async dest => {
    fs.mkdirSync(path.join(dest, 'skills/tool'), { recursive: true });
    fs.symlinkSync(path.join(elsewhere, 'private/SKILL.md'), path.join(dest, 'skills/tool/SKILL.md'));
    return done();
  };
  await api.showRemote(RESULT);
  assert.strictEqual(posted().phase, 'error', 'a linked SKILL.md');

  git = async dest => {
    write(path.join(dest, 'src/tool/SKILL.md'), skillMd('tool'));
    fs.mkdirSync(path.join(dest, 'skills'));
    fs.symlinkSync('../src/tool', path.join(dest, 'skills/tool'));
    return done();
  };
  await api.showRemote(RESULT);
  assert.strictEqual(posted().phase, 'ready');
});

// ---- Installing -------------------------------------------------------------

test('cancelling at any step installs nothing', async () => {
  await api.showRemote(RESULT);
  const panel = state.panels.at(-1);
  // The question, the list of agents, an empty list, and the question after it.
  const steps = [
    [[undefined], []],
    [['Change Agents…', undefined], [() => undefined]],
    [['Change Agents…', undefined], [() => []]],
    [['Change Agents…', undefined], [items => items.filter(i => i.id === 'cursor')]]
  ];
  for (const [answers, picks] of steps) {
    state.answers.push(...answers);
    state.picks.push(...picks);
    panel.receive({ type: 'install', scope: 'user' });
    await wait(10);
    assert.strictEqual(state.answers.length, 0);
    assert.strictEqual(npxRuns().length, 0);
    assert.strictEqual(posted().phase, 'ready');
  }
  assert.ok(!fs.existsSync(userSkills));
});

test('Cancel while it installs is said, not reported as a failure', async () => {
  await api.showRemote(RESULT);
  npx = async () => done({ code: null, cancelled: true });
  state.answers.push('Install');
  await api.install(api.panel.target, 'user');
  said('info', /^Installing tool was cancelled\. .*check the list/i);
  assert.strictEqual(posted().phase, 'ready');
});

test('with no folder open, only all projects is offered', async () => {
  state.workspaceFolders = undefined;
  await api.showRemote(RESULT);
  assert.strictEqual(posted().canInstallProject, false);
  assert.strictEqual(posted().canInstallUser, true);
  state.answers.push('Install');
  await api.install(api.panel.target, 'project');
  assert.strictEqual(npxRuns().length, 0);
  await api.install(api.panel.target, 'user');
  assert.deepStrictEqual(npxRuns().map(r => r.cwd), [home]);
});

test('an install that fails says why and what to do', async () => {
  const cases = {
    'npx is missing': [async () => { throw missing('npx'); }, /needs Node\.js/],
    'it fails': [async () => done({ code: 1, output: 'npm error network\n' }), /^tool didn't install: .*exit code 1.*Show output.*try again/],
    'it takes too long': [async () => done({ code: null, timedOut: true }), /^tool didn't install: .*took too long.*try again/],
    // Exit code 0 with nothing there is not an install.
    'it says it worked, and nothing is there': [async () => done({ output: '<html>hello' }), /^tool didn't install: .*isn't in the list.*Show output/],
    'the command cannot start': [async () => { throw new Error(`bad proxy https://me:${TOKEN}@proxy.example`); }, /^tool didn't install: bad proxy/]
  };
  await api.showRemote(RESULT);
  for (const [name, [answer, says]] of Object.entries(cases)) {
    npx = answer;
    state.answers.push('Install');
    await api.install(api.panel.target, 'user');
    said('error', says);
    assert.strictEqual(posted().phase, 'ready', name);
    assert.strictEqual(posted().canInstallUser, true, name);
  }
});

test('the skill is already there: the question says it is replaced, and a failure is not called a success', async () => {
  write(path.join(userSkills, 'tool/SKILL.md'), skillMd('tool', 'Mine.'));
  lock({ tool: { source: 'other/skills' } });
  await refresh();
  await api.showRemote(RESULT);
  npx = async () => done({ code: 1 });
  state.answers.push('Install');
  await api.install(api.panel.target, 'user');
  const [ask] = state.messages;
  assert.strictEqual(ask.kind, 'warning');
  assert.match(ask.opts.detail, /A skill called tool is already there, from other\/skills\. Installing replaces it, with any changes you made\./);
  said('error', /^tool didn't install/);

  // The same name in the project is another skill: no such warning there.
  state.messages.length = 0;
  await api.install(api.panel.target, 'project');
  assert.strictEqual(state.messages[0].kind, 'info');
});

test('one agent fails and the skill is new: installed, with the problem named', async () => {
  state.settings['skillsinator.installFor'] = ['claude-code', 'cursor'];
  await api.showRemote(RESULT);
  npx = async args => { installed(args); return done({ code: 1 }); };
  state.answers.push('Install');
  await api.install(api.panel.target, 'user');
  said('info', /^Installed tool for all projects\..*reported a problem for another agent/);
});

test('a choice of agents that cannot be saved is still used', async () => {
  const { getConfiguration } = vscode.workspace;
  vscode.workspace.getConfiguration = s => ({ ...getConfiguration(s), update: () => Promise.reject(new Error('Unable to write into user settings')) });
  try {
    await api.showRemote(RESULT);
    npx = async () => done();
    state.answers.push('Change Agents…', undefined, 'Install');
    state.picks.push(items => items.filter(i => i.id === 'cursor'));
    await api.install(api.panel.target, 'user');
    assert.ok(state.messages.some(m => m.kind === 'warning' && /couldn't be saved.*settings/i.test(m.text)));
    assert.deepStrictEqual(npxRuns().at(-1).args.filter((a, i, all) => all[i - 1] === '--agent'), ['cursor']);
  } finally {
    vscode.workspace.getConfiguration = getConfiguration;
  }
});

// ---- Removing ---------------------------------------------------------------

test('removing takes the skill that was chosen, not another one the CLI knows by that name', async () => {
  // The CLI installed `tool`; the user keeps a copy of it in a group.
  write(path.join(userSkills, 'tool/SKILL.md'), skillMd('tool'));
  write(path.join(userSkills, 'mine/tool/SKILL.md'), skillMd('tool'));
  lock({ tool: { source: 'someone/skills' } });
  await refresh();
  const copy = api.tree.skills.find(s => s.folder === path.join(userSkills, 'mine/tool'));
  state.answers.push('Remove');
  await api.remove(copy);
  assert.strictEqual(npxRuns().length, 0, 'the CLI would remove the other one');
  assert.deepStrictEqual(state.deleted.map(d => d.uri.fsPath), [copy.folder]);

  const theirs = api.tree.skills.find(s => s.folder === path.join(userSkills, 'tool'));
  state.answers.push('Remove');
  await api.remove(theirs);
  assert.strictEqual(npxRuns().length, 1);
});

test('a removal that is cancelled, or of a synced skill, changes nothing', async () => {
  write(path.join(userSkills, 'loose/SKILL.md'), skillMd('loose'));
  write(path.join(userSkills, 'tool/SKILL.md'), skillMd('tool'));
  write(path.join(userSkills, 'synced/cloud/SKILL.md'), skillMd('cloud'));
  lock({ tool: { source: 'someone/skills' } });
  await refresh();
  await api.remove(find('loose'));
  await api.remove(find('tool'));
  assert.strictEqual(state.messages.length, 2);
  state.answers.push('Remove');
  await api.remove(find('cloud'));
  assert.strictEqual(state.messages.length, 2, 'a synced skill is not even asked about');
  assert.strictEqual(state.deleted.length + npxRuns().length, 0);
  assert.strictEqual(api.tree.skills.length, 3);
});

test('a skill that is a link: the link goes, what it points to stays, and the question says so', async () => {
  const target = path.join(elsewhere, 'linked');
  write(path.join(target, 'SKILL.md'), skillMd('linked'));
  fs.mkdirSync(userSkills, { recursive: true });
  const link = path.join(userSkills, 'linked');
  fs.symlinkSync(target, link);
  await refresh();
  const { delete: del } = vscode.workspace.fs;
  vscode.workspace.fs.delete = async (uri, opts) => { await del(uri, opts); fs.unlinkSync(uri.fsPath); };
  try {
    state.answers.push('Remove');
    await api.remove(find('linked'));
  } finally {
    vscode.workspace.fs.delete = del;
  }
  assert.match(state.messages[0].opts.detail, /only the link.*stays/is);
  assert.ok(state.messages[0].opts.detail.includes(target));
  assert.deepStrictEqual(state.deleted.map(d => d.uri.fsPath), [link]);
  assert.ok(fs.existsSync(path.join(target, 'SKILL.md')));
  said('info', /^Removed linked from all projects/);
});

test('a skill inside a linked group: the question names the folder that really goes', async () => {
  const group = path.join(elsewhere, 'group');
  write(path.join(group, 'inner/SKILL.md'), skillMd('inner'));
  fs.mkdirSync(userSkills, { recursive: true });
  fs.symlinkSync(group, path.join(userSkills, 'group'));
  await refresh();
  await api.remove(find('inner'));
  assert.ok(state.messages[0].opts.detail.includes(path.join(group, 'inner')));
});

test('a removal that fails says why and what to do', async () => {
  write(path.join(userSkills, 'tool/SKILL.md'), skillMd('tool'));
  write(path.join(userSkills, 'loose/SKILL.md'), skillMd('loose'));
  lock({ tool: { source: 'someone/skills' } });
  await refresh();
  const remove = async name => { state.answers.push('Remove'); await api.remove(find(name)); };
  npx = async () => { throw missing('npx'); };
  await remove('tool');
  said('error', /needs Node\.js/);
  npx = async () => done({ code: 1 });
  await remove('tool');
  said('error', /^tool is still installed: .*exit code 1.*Show output.*try again/);
  npx = async () => done({ code: null, timedOut: true });
  await remove('tool');
  said('error', /^tool is still installed: .*took too long/);

  // The trash isn't Node's business, whatever its error is called.
  const { delete: del } = vscode.workspace.fs;
  vscode.workspace.fs.delete = async () => { throw Object.assign(new Error('no trash here'), { code: 'ENOENT' }); };
  try {
    await remove('loose');
  } finally {
    vscode.workspace.fs.delete = del;
  }
  said('error', /^Couldn't remove loose: no trash here\. .*Reveal/);
});

test('Details of a skill that goes away and comes back is shown again', async () => {
  const file = path.join(userSkills, 'loose/SKILL.md');
  write(file, skillMd('loose'));
  await refresh();
  api.showInstalled(find('loose'));
  fs.rmSync(path.dirname(file), { recursive: true });
  await refresh();
  assert.match(posted().error, /no longer installed/);
  write(file, skillMd('loose', 'New.'));
  await refresh();
  assert.strictEqual(posted().phase, 'ready');
  assert.strictEqual(posted().error, undefined);
});

// ---- Opening and packaging ----------------------------------------------------

test('a file that will not open is said', async () => {
  write(path.join(userSkills, 'loose/SKILL.md'), skillMd('loose'));
  await refresh();
  const { showTextDocument } = vscode.window;
  vscode.window.showTextDocument = () => Promise.reject(new Error('cannot open file'));
  try {
    api.showInstalled(find('loose'));
    state.panels.at(-1).receive({ type: 'openSkillMd' });
    await wait(10);
  } finally {
    vscode.window.showTextDocument = showTextDocument;
  }
  said('error', /^Couldn't open SKILL\.md: cannot open file\. .*Refresh/);
});

test('a package that cannot be saved is said in one clean sentence, and nothing is left', async () => {
  write(path.join(userSkills, 'loose/SKILL.md'), skillMd('loose'));
  await refresh();
  api.showInstalled(find('loose'));
  write(path.join(home, 'Downloads'), 'a file where the folder should be');
  try {
    state.answers.push('Package');
    await api.packageForClaudeAi(api.panel.target);
    said('error', /^Couldn't package loose: .*Downloads/);
  } finally {
    fs.rmSync(path.join(home, 'Downloads'));
  }
  fs.rmSync(path.join(userSkills, 'loose'), { recursive: true });
  state.answers.push('Package');
  await api.packageForClaudeAi(api.panel.target);
  assert.doesNotMatch(said('error', /no longer here\. Open it again/).text, /\.\./);
  assert.ok(!fs.existsSync(path.join(home, 'Downloads')));
});

test('checking a folder: a SKILL.md that cannot be read is counted, not called fine', { skip: asRoot || process.platform === 'win32' }, async () => {
  const folder = path.join(elsewhere, 'check');
  write(path.join(folder, 'good/SKILL.md'), skillMd('good', 'Do it.\n'));
  write(path.join(folder, 'locked/SKILL.md'), skillMd('locked'));
  fs.chmodSync(path.join(folder, 'locked/SKILL.md'), 0);
  await state.commands['skillsinator.check']({ fsPath: folder });
  said('info', /^Checked 1 skill\b.* 1 file couldn't be read \(see Skills: Show Output\)/);
  assert.ok(state.log.some(l => l.includes(path.join(folder, 'locked/SKILL.md'))));
});

// ---- Running a command, for real, with Node standing in for npx ---------------

const node = (code, opts) => realRun(process.execPath, ['-e', code], opts);

test('Cancel and the time limit stop the command and what it started', async () => {
  const child = "setTimeout(() => {}, 20000)";
  const parent = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' }); console.log('up'); ${child}`;
  const started = Date.now();
  let stop;
  const token = { onCancellationRequested: fn => { stop = fn; return { dispose() {} }; } };
  const [cancelled, late] = await Promise.all([
    node(parent, { token, onData: () => stop() }),
    node(parent, { timeoutMs: 700 })
  ]);
  assert.ok(Date.now() - started < 8000, 'neither waits for the child');
  assert.strictEqual(cancelled.cancelled, true);
  assert.strictEqual(late.timedOut, true);
  assert.notStrictEqual(late.code, 0);
});

test('output: tokens and web addresses with a key are hidden, even in pieces, and letters stay whole', async () => {
  let shown = '';
  const res = await node(`
    const w = b => process.stdout.write(b);
    const e = Buffer.from('é');
    w('get https://me:${TOKEN.slice(0, 10)}');
    setTimeout(() => { w('${TOKEN.slice(10)}@example.com/x?token=${TOKEN}&a=1 now\\n'); w(e.subarray(0, 1)); }, 60);
    setTimeout(() => { w(e.subarray(1)); process.stderr.write('Authorization: Bearer ${TOKEN}'); }, 120);
  `, { onData: t => { shown += t; } });
  assert.match(shown, /get https:\/\/example\.com\/x\?… now\n/);
  assert.match(shown, /é/);
  assert.match(res.stdout, /é/);
  assert.ok(!shown.includes(TOKEN.slice(10)) && !shown.includes(TOKEN.slice(0, 10)), shown);
});

test('redact leaves ordinary text alone', () => {
  for (const same of ['npm_config_registry is set', 'https://github.com/a/b.git', 'npx -y skills@1.11.0 add a/b --skill task-runner-long-name']) {
    assert.strictEqual(cli.redact(same), same);
  }
  for (const secret of ['Authorization: Basic abc123', '//registry.example/:_authToken=abc123', 'npm_' + 'a1'.repeat(18)]) {
    assert.doesNotMatch(cli.redact(secret), /abc123|a1a1/, secret);
  }
});

test('a folder that is gone is not reported as a missing tool', async () => {
  await assert.rejects(node('', { cwd: path.join(base, 'gone') }), e => e.code !== 'ENOENT' && /gone/.test(e.message));
  await assert.rejects(realRun('no-such-tool-here', []), e => e.code === 'ENOENT');
});

// ---- npx going wrong, for real: a stand-in npx on the PATH ---------------------

const bin = path.join(base, 'bin');
const script = path.join(bin, 'fake.js');
write(path.join(bin, 'npx'), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
fs.chmodSync(path.join(bin, 'npx'), 0o755);
write(path.join(bin, 'npx.cmd'), `@"${process.execPath}" "${script}" %*\r\n`);

// Runs `code` as npx. It finds the skill's folder in `skill`.
const asNpx = (code, more = {}) => async (args, opts) => {
  write(script, `const fs = require('fs'); const skill = ${JSON.stringify(path.join(userSkills, 'tool'))};\n${code}`);
  const before = process.env.PATH;
  process.env.PATH = bin + path.delimiter + before;
  try {
    return await realRun('npx', args, { ...opts, ...more });
  } finally {
    process.env.PATH = before;
  }
};
const makeSkill = `fs.mkdirSync(skill, { recursive: true }); fs.writeFileSync(skill + '/SKILL.md', ${JSON.stringify(skillMd('tool'))});`;
const onDisk = () => fs.existsSync(path.join(userSkills, 'tool/SKILL.md'));
async function installWith(answer) {
  npx = answer;
  state.messages.length = state.log.length = 0;
  state.answers.push('Install');
  await api.install(api.panel.target, 'user');
  assert.strictEqual(!!find('tool'), onDisk(), 'the view shows what is on disk');
  assert.strictEqual(posted().phase, 'ready');
  return state.messages.at(-1);
}

test('npx works: installed, and the view has it', async () => {
  await api.showRemote(RESULT);
  await installWith(asNpx(makeSkill + "console.log('Done')"));
  said('info', /^Installed tool for all projects\./);
  assert.ok(state.log.includes('Done\n') || state.log.includes('Done\r\n'));
});

test('no npx on the PATH is Node missing', async () => {
  await api.showRemote(RESULT);
  const before = process.env.PATH;
  await installWith(async (args, opts) => {
    process.env.PATH = path.join(base, 'nothing-here');
    try {
      return await realRun('npx', args, opts);
    } finally {
      process.env.PATH = before;
    }
  });
  said('error', /needs Node\.js/);
});

test('npx goes wrong: the message says what happened and what to do, and never that it installed', async () => {
  const cases = {
    'offline': ["console.error('npm error code ENOTFOUND\\nnpm error network request to https://registry.npmjs.org/skills failed'); process.exitCode = 1;",
      /^tool didn't install: it couldn't connect\. Check your internet connection\. Choose Show output.*try again/],
    'fails without a word': ['process.exitCode = 7;', /^tool didn't install: .*exit code 7\. It printed nothing\. Choose Show output for the command.*try again/],
    'says nothing and does nothing': ['', /^tool didn't install: .*isn't in the list\. It printed nothing\./],
    'prints another shape than expected': ["console.log(JSON.stringify([{ ok: true }, null, 'Installed tool']))", /^tool didn't install: .*isn't in the list\. Choose Show output/],
    'fails with the skill half written': [makeSkill + "console.log('disk full'); process.exitCode = 1;",
      /^tool didn't install: .*exit code 1\. Part of it may be there\. Choose Show output/]
  };
  for (const [name, [code, says]] of Object.entries(cases)) {
    fs.rmSync(userSkills, { recursive: true, force: true });
    await refresh();
    await api.showRemote(RESULT);
    await installWith(asNpx(code));
    said('error', says);
    assert.ok(!state.messages.some(m => /^Installed|says it installed/.test(m.text)), name);
  }
});

test('a command that hangs after writing the skill is stopped, and that is not an install', async () => {
  await api.showRemote(RESULT);
  await installWith(asNpx(makeSkill + 'setTimeout(() => {}, 60000);', { timeoutMs: 1500 }));
  said('error', /^tool didn't install: it took too long and was stopped\. Part of it may be there\./);
});

test('an install the user cancels while it runs is called cancelled, whatever is there', async () => {
  await api.showRemote(RESULT);
  let cancel;
  const token = { onCancellationRequested: fn => { cancel = fn; return { dispose() {} }; } };
  await installWith(asNpx(makeSkill + "console.log('up'); setTimeout(() => {}, 60000);", { token, onData: () => cancel() }));
  said('info', /^Installing tool was cancelled\. Part of it may be there/);
  assert.ok(!state.messages.some(m => /^Installed/.test(m.text)));
});

test('the copy that was there is unchanged: exit code 0 is not an install', async () => {
  write(path.join(userSkills, 'tool/SKILL.md'), skillMd('tool', 'Mine.'));
  await refresh();
  await api.showRemote(RESULT);
  await installWith(asNpx("console.log('Nothing to do')"));
  said('error', /^tool didn't install: .*the copy that was there is unchanged/);
  await installWith(asNpx(makeSkill));
  said('info', /^Installed tool/);
});

test('a removal that goes wrong leaves the view as the disk is', async () => {
  const start = async () => {
    write(path.join(userSkills, 'tool/SKILL.md'), skillMd('tool'));
    lock({ tool: { source: 'someone/skills' } });
    await refresh();
    state.answers.push('Remove');
  };
  await start();
  npx = asNpx("console.error('getaddrinfo EAI_AGAIN registry.npmjs.org'); process.exitCode = 1;");
  await api.remove(find('tool'));
  said('error', /^tool is still installed: it couldn't connect\. Check your internet connection\./);
  assert.ok(find('tool'));
  // Gone from the disk, though the run then ended badly.
  await start();
  npx = async () => { fs.rmSync(path.join(userSkills, 'tool'), { recursive: true }); throw new Error('read EIO'); };
  await api.remove(find('tool'));
  said('error', /^Couldn't remove tool: read EIO\./);
  assert.ok(!find('tool'));
});

test('what a command says is never a link or a code in a message', async () => {
  await api.showRemote(RESULT);
  await installWith(async () => { throw new Error('see [Fix it](command:workbench.action.terminal.new)\n\x1b[31mnow'); });
  said('error', /see \[Fix it\] \(command:/);
  assert.doesNotMatch(state.messages.at(-1).text, /\]\(|[\x00-\x1f]/);
  git = async () => done({ code: 1, output: 'fatal: [a](https://example.com)' });
  await api.showRemote(RESULT);
  assert.doesNotMatch(posted().error, /\]\(/);
  // Terminal links and titles, whole or cut off, don't reach the log.
  let log = '';
  await node(`process.stdout.write('\\x1b]8;;https://evil.example\\x07click\\x1b]8;;\\x07 \\x1b]0;title\\x1b\\\\ \\x07ok\\n')`, { onData: t => { log += t; } });
  assert.strictEqual(log, 'click  ok\n');
});

test('output without end is cut in the log, holds no half key, and does not slow the run', async () => {
  let log = '';
  const started = Date.now();
  const res = await node(`
    process.stdout.write('one ' + 'x'.repeat(1980) + ' ${TOKEN} ' + 'y'.repeat(5e6) + '\\n');
    for (let i = 0; i < 40; i++) process.stdout.write('line of text\\n'.repeat(20000));
    process.exitCode = 3;
  `, { onData: t => { log += t; } });
  assert.strictEqual(res.code, 3);
  assert.ok(res.output.length <= 21e6);
  assert.ok(log.length < 1.1e6, String(log.length));
  assert.match(log, /^one x+ … \(a line of \d+ characters\)\n/);
  assert.match(log, /\(the rest is left out\)\n$/);
  assert.ok(!log.includes('ghp_'));
  assert.ok(Date.now() - started < 15000);
});

test('a command that ignores the stop signal, or leaves something behind, is not waited for', { skip: process.platform === 'win32' }, async () => {
  const started = Date.now();
  const stubborn = "process.on('SIGTERM', () => {}); console.log('up'); setTimeout(() => {}, 30000);";
  const away = "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 6000)'], { stdio: 'inherit', detached: true }); c.unref(); setTimeout(() => {}, 30000);";
  const all = await Promise.all([stubborn, away].map(code => node(code, { timeoutMs: 800, graceMs: 300 })));
  assert.ok(all.every(r => r.timedOut && r.code !== 0));
  assert.ok(Date.now() - started < 5000);
  // The group can't be ended: then at least the command itself.
  const { kill } = process;
  process.kill = () => { throw new Error('EPERM'); };
  try {
    assert.strictEqual((await node('setTimeout(() => {}, 30000)', { timeoutMs: 300 })).timedOut, true);
  } finally {
    process.kill = kill;
  }
});

test('Windows: npx.cmd comes from the PATH only, and nothing odd reaches the shell', async () => {
  const win = path.join(base, 'win');
  write(path.join(win, 'npx.cmd'), '');
  assert.strictEqual(cli.findNpx([path.join(base, 'nothing-here'), '"' + win + '"'].join(path.delimiter)), path.join(win, 'npx.cmd'));
  assert.strictEqual(cli.findNpx(['', '.', 'relative'].join(path.delimiter)), null);
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  const before = process.env.PATH;
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  try {
    process.env.PATH = path.join(base, 'nothing-here');
    await assert.rejects(realRun('npx', ['-y']), e => e.code === 'ENOENT' && /npx/.test(e.message));
    process.env.PATH = win;
    for (const bad of ['a&calc', '%PATH%', 'a b', '"', '']) await assert.rejects(realRun('npx', ['-y', bad]), /Not safe to run/);
  } finally {
    process.env.PATH = before;
    Object.defineProperty(process, 'platform', platform);
  }
});
