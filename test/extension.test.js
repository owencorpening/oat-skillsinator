const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { state } = require('./vscode-mock');

// A fake home and project, so nothing touches the real ~/.claude.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-home-'));
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-project-'));
const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-storage-'));
process.env.HOME = home;
delete process.env.CLAUDE_CONFIG_DIR;
test.after(() => [home, project, storage].forEach(d => fs.rmSync(d, { recursive: true, force: true })));

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
const skillMd = (name, description, extra = '') => `---\nname: ${name}\ndescription: ${description}\n${extra}---\n`;
write(path.join(home, '.claude/skills/alpha/SKILL.md'), skillMd('alpha', 'Alpha.', 'disable-model-invocation: true\n'));
write(path.join(home, '.claude/skills/synced/beta/SKILL.md'), skillMd('beta', 'Beta.'));
state.workspaceFolders = [{ uri: { fsPath: project, scheme: 'file' } }];

const cli = require('../src/cli');
const calls = [];
// Stand-in for git and npx: git "downloads" a repo with one skill in it,
// npx "installs" it. Nothing is downloaded or run.
cli.run = async (cmd, args, opts = {}) => {
  calls.push({ cmd, args, cwd: opts.cwd });
  if (cmd === 'git') {
    const dest = args[args.length - 1];
    write(path.join(dest, 'skills/grilling/SKILL.md'), skillMd('grilling', 'Grills you.'));
    write(path.join(dest, 'skills/grilling/run.sh'), 'echo hi');
    return { code: 0, output: '' };
  }
  if (cmd === 'npx' && args.includes('add')) {
    const base = args.includes('-g') ? path.join(home, '.claude/skills') : path.join(project, '.claude/skills');
    write(path.join(base, 'grilling/SKILL.md'), skillMd('grilling', 'Grills you.'));
    return { code: 0, output: 'Installed' };
  }
  return { code: 0, output: '' };
};

const ext = require('../src/extension');
const pkg = require('../package.json');
const api = ext.activate({
  subscriptions: [],
  extensionUri: { fsPath: path.join(__dirname, '..') },
  globalStorageUri: { fsPath: storage }
});
const wait = ms => new Promise(r => setTimeout(r, ms));
const lastPosted = () => {
  const p = state.panels[state.panels.length - 1];
  return p.posted[p.posted.length - 1].state;
};

test('every contributed command is registered, and every menu names a real command', () => {
  const declared = pkg.contributes.commands.map(c => c.command).sort();
  assert.deepStrictEqual(Object.keys(state.commands).sort(), declared);
  const used = [
    ...Object.values(pkg.contributes.menus).flat().map(m => m.command),
    ...pkg.contributes.keybindings.map(k => k.command)
  ];
  for (const c of used) assert.ok(declared.includes(c), c + ' is not declared');
});

test('the tree groups skills by scope and marks manual-only and synced skills', () => {
  const provider = state.treeView.provider;
  const groups = provider.getChildren();
  assert.deepStrictEqual(groups.map(g => provider.getTreeItem(g).label), ['All projects', 'This project']);
  assert.strictEqual(provider.getTreeItem(groups[1]).description, 'none');
  const skills = provider.getChildren(groups[0]);
  const items = skills.map(s => provider.getTreeItem(s));
  assert.deepStrictEqual(items.map(i => [i.label, i.iconPath.id, i.contextValue]), [
    ['alpha', 'terminal', 'skill'],
    ['beta', 'book', 'skill.synced']
  ]);
  assert.strictEqual(items[0].command.command, 'skillsinator.openSkill');
  assert.deepStrictEqual(provider.getParent(skills[0]), { kind: 'group', scope: 'user' });
});

test('details for an installed skill: locked-down page, review, and a remove that asks first', async () => {
  const provider = state.treeView.provider;
  const alpha = provider.getChildren(provider.getChildren()[0])[0];
  await state.commands['skillsinator.details'](alpha);
  const panel = state.panels[0];
  assert.match(panel.webview.html, /default-src 'none'/);
  assert.match(panel.webview.html, /script-src 'nonce-[^']+'/);
  assert.doesNotMatch(panel.webview.html, /unsafe-/);
  const s = lastPosted();
  assert.strictEqual(s.review.manualOnly, true);
  assert.strictEqual(s.canRemove, true);

  // Declining the confirmation removes nothing.
  panel.receive({ type: 'remove' });
  await wait(10);
  const ask = state.messages.pop();
  assert.strictEqual(ask.opts.modal, true);
  assert.match(ask.opts.detail, /trash/);
  assert.strictEqual(state.deleted.length, 0);

  // Saying Remove moves a skill with no known source to the trash.
  state.answers.push('Remove');
  panel.receive({ type: 'remove' });
  await wait(10);
  assert.strictEqual(state.deleted.length, 1);
  assert.strictEqual(state.deleted[0].opts.useTrash, true);
});

test('find, review and install: nothing installs until the user says Install', async () => {
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ skills: [{ source: 'mattpocock/skills', skillId: 'grilling', installs: 400 }] })
  });
  state.commands['skillsinator.find']();
  const qp = state.quickPicks[state.quickPicks.length - 1];
  qp.value = 'grill';
  qp.handlers.value('grill');
  await wait(400);
  assert.strictEqual(qp.items.length, 1);
  assert.match(qp.items[0].detail, /400 installs/);
  assert.match(qp.items[0].detail, /Few installs/);

  qp.selectedItems = [qp.items[0]];
  qp.handlers.accept();
  await wait(20);
  assert.strictEqual(calls[0].cmd, 'git');
  let s = lastPosted();
  assert.strictEqual(s.phase, 'ready');
  assert.deepStrictEqual(s.review.codeFiles, ['run.sh']);
  assert.strictEqual(s.canInstallUser, true);
  assert.strictEqual(s.canInstallProject, true);

  const panel = state.panels[0];
  // A made-up scope from the page is ignored.
  panel.receive({ type: 'install', scope: 'everywhere' });
  // Cancel at the confirmation: npx never runs.
  panel.receive({ type: 'install', scope: 'user' });
  await wait(10);
  const ask = state.messages.pop();
  assert.strictEqual(ask.kind, 'warning');
  assert.match(ask.opts.detail, /1 file that can run code/);
  assert.match(ask.opts.detail, /npx -y skills@[\d.]+ add mattpocock\/skills --skill grilling --agent claude-code -y -g/);
  assert.ok(!calls.some(c => c.cmd === 'npx'));

  state.answers.push('Install');
  panel.receive({ type: 'install', scope: 'user' });
  await wait(20);
  const npx = calls.find(c => c.cmd === 'npx');
  assert.strictEqual(npx.cwd, home);
  assert.match(state.messages.pop().text, /Installed grilling for all projects/);
  s = lastPosted();
  assert.deepStrictEqual(s.installedIn, ['all projects']);
  assert.strictEqual(s.canInstallUser, false);

  // Closing the panel deletes the review download.
  const reviews = path.join(storage, 'reviews');
  assert.strictEqual(fs.readdirSync(reviews).length, 1);
  panel.dispose();
  assert.strictEqual(fs.readdirSync(reviews).length, 0);
});
