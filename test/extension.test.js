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
write(path.join(home, '.claude/skills/gamma/SKILL.md'), skillMd('gamma', 'Gamma.'));
write(path.join(home, '.agents/.skill-lock.json'), JSON.stringify({ skills: { gamma: { source: 'someone/skills' } } }));
// A deleted skill in the trash is not installed.
write(path.join(home, '.claude/skills/.trash/123/old/SKILL.md'), skillMd('old', 'Deleted.'));
state.workspaceFolders = [{ uri: { fsPath: project, scheme: 'file' } }];

const cli = require('../src/cli');
const calls = [];
let npxCode = 0;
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
    if (!args.includes('claude-code')) return { code: npxCode, output: '' };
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
  const submenus = (pkg.contributes.submenus || []).map(s => s.id);
  for (const item of Object.values(pkg.contributes.menus).flat()) {
    if (item.submenu) assert.ok(submenus.includes(item.submenu), item.submenu + ' is not a declared submenu');
  }
  for (const c of used.filter(Boolean)) assert.ok(declared.includes(c), c + ' is not declared');
  // Every declared submenu is used as a menu.
  for (const s of submenus) assert.ok(pkg.contributes.menus[s], s + ' has no items');
});

test('the tree groups skills by scope, then by source, and skips the trash', () => {
  const provider = state.treeView.provider;
  const groups = provider.getChildren();
  assert.deepStrictEqual(groups.map(g => provider.getTreeItem(g).label), ['All projects', 'This project']);
  assert.strictEqual(provider.getTreeItem(groups[0]).description, '3');
  assert.strictEqual(provider.getTreeItem(groups[1]).description, 'none');
  assert.deepStrictEqual(provider.getChildren(groups[1]), []);

  // Repos first, then synced, then unknown.
  const sources = provider.getChildren(groups[0]);
  const sourceItems = sources.map(s => provider.getTreeItem(s));
  assert.deepStrictEqual(sourceItems.map(i => [i.label, i.description, i.iconPath.id]), [
    ['someone/skills', '1', 'github'],
    ['Synced from your Claude account', '1', 'cloud'],
    ['Source not recorded', '1', 'question']
  ]);

  const names = sources.map(s => provider.getChildren(s).map(n => provider.getTreeItem(n).label));
  assert.deepStrictEqual(names, [['gamma'], ['beta'], ['alpha']]);

  const alpha = provider.getChildren(sources[2])[0];
  const item = provider.getTreeItem(alpha);
  assert.deepStrictEqual([item.iconPath.id, item.contextValue, item.command.command], ['terminal', 'skill', 'skillsinator.openSkill']);
  assert.strictEqual(provider.getTreeItem(provider.getChildren(sources[1])[0]).contextValue, 'skill.synced');

  // Parents lead back up, so reveal() can open the groups.
  const parent = provider.getParent(alpha);
  assert.deepStrictEqual(parent, { kind: 'source', scope: 'user', source: 'unknown' });
  assert.deepStrictEqual(provider.getParent(parent), { kind: 'group', scope: 'user' });
});

test('details for an installed skill: locked-down page, review, and a remove that asks first', async () => {
  const provider = state.treeView.provider;
  const unknown = provider.getChildren(provider.getChildren()[0]).find(s => s.source === 'unknown');
  const alpha = provider.getChildren(unknown)[0];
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
  // First a "show in the Skills view" entry, a separator, then the result.
  assert.strictEqual(qp.items.length, 3);
  assert.match(qp.items[0].label, /Show 1 result in the Skills view/);
  const hit = qp.items[2];
  assert.match(hit.detail, /400 installs/);
  assert.match(hit.detail, /Few installs/);

  qp.selectedItems = [hit];
  qp.handlers.accept();
  await wait(20);
  assert.strictEqual(calls[0].cmd, 'git');
  // Picking a result also switches the list to the search results.
  assert.strictEqual(state.treeView.title, 'Search Results');
  assert.strictEqual(state.treeView.description, '“grill”');
  assert.ok(state.executed.some(c => c[0] === 'setContext' && c[1] === 'skillsinator.mode' && c[2] === 'search'));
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

test('the list switches between Installed and Search Results; clicking a result opens Details', async () => {
  const provider = state.treeView.provider;
  state.commands['skillsinator.showInstalled']();
  assert.strictEqual(state.treeView.title, 'Installed');
  assert.strictEqual(state.treeView.description, undefined);
  assert.deepStrictEqual(provider.getChildren().map(g => g.kind), ['group', 'group']);

  state.commands['skillsinator.showSearch']();
  assert.strictEqual(state.treeView.title, 'Search Results');
  const results = provider.getChildren();
  assert.deepStrictEqual(results.map(r => r.kind), ['result']);
  const item = provider.getTreeItem(results[0]);
  assert.strictEqual(item.label, 'grilling');
  assert.match(item.description, /mattpocock\/skills/);
  // Installed by the previous test, so it shows a check.
  assert.strictEqual(item.iconPath.id, 'check');
  assert.strictEqual(item.command.command, 'skillsinator.openResult');

  const before = state.panels.length;
  state.commands[item.command.command](...item.command.arguments);
  await wait(20);
  assert.strictEqual(state.panels.length, before + 1);
  assert.strictEqual(state.panels[state.panels.length - 1].title, 'Skill: grilling');

  state.commands['skillsinator.openOnSkillsSh'](results[0]);
  assert.strictEqual(state.external.pop(), 'https://skills.sh/mattpocock/skills/grilling');

  // The menu greys out the mode you're already in.
  const cmds = Object.fromEntries(pkg.contributes.commands.map(c => [c.command, c]));
  assert.strictEqual(cmds['skillsinator.showInstalled'].enablement, 'skillsinator.mode != installed');
  assert.strictEqual(cmds['skillsinator.showSearch'].enablement, 'skillsinator.mode != search');
  assert.deepStrictEqual(pkg.contributes.menus['skillsinator.show'].map(m => m.command), ['skillsinator.showInstalled', 'skillsinator.showSearch']);
});

test('Restricted Mode: nothing runs in an untrusted project, all-projects installs still work', async () => {
  assert.strictEqual(pkg.capabilities.untrustedWorkspaces.supported, 'limited');
  state.trusted = false;
  try {
    const before = calls.length;
    await api.showRemote({ name: 'grilling', source: 'mattpocock/skills', installs: 400 });
    await wait(20);
    const s = lastPosted();
    assert.strictEqual(s.canInstallProject, false);
    assert.match(s.note, /trusted folder/);
    const panel = state.panels[state.panels.length - 1];
    panel.receive({ type: 'install', scope: 'project' });
    await wait(10);
    assert.match(state.messages.pop().text, /needs a trusted folder/);
    assert.ok(!calls.slice(before).some(c => c.cmd === 'npx'), 'npx must not run');

    // A project skill can't be removed either.
    write(path.join(project, '.claude/skills/delta/SKILL.md'), skillMd('delta', 'Delta.'));
    state.commands['skillsinator.refresh']();
    const deletes = state.deleted.length;
    const delta = api.tree.skills.find(sk => sk.name === 'delta');
    await api.remove(delta);
    assert.match(state.messages.pop().text, /needs a trusted folder/);
    assert.strictEqual(state.deleted.length, deletes);
  } finally {
    state.trusted = true;
  }
});

test('Change Agents… picks the agents, keeps the choice, and the CLI exit code decides success without Claude Code', async () => {
  const flags = args => args.filter((a, i) => args[i - 1] === '--agent');
  await api.showRemote({ name: 'grilling', source: 'mattpocock/skills', installs: 400 });
  await wait(20);
  const panel = state.panels[state.panels.length - 1];
  let before = calls.length;

  // Change Agents…, pick Cursor and Codex, then cancel the confirmation.
  state.answers.push('Change Agents…');
  state.picks.push(items => items.filter(i => i.id === 'codex' || i.id === 'cursor'));
  panel.receive({ type: 'install', scope: 'project' });
  await wait(20);
  const first = state.messages[state.messages.length - 2];
  assert.deepStrictEqual(first.buttons, ['Install', 'Change Agents…']);
  assert.match(first.opts.detail, /For: Claude Code\./);
  const qp = state.lastQuickPick;
  assert.strictEqual(qp.opts.canPickMany, true);
  assert.strictEqual(qp.items[0].id, 'claude-code');
  assert.strictEqual(qp.items[0].picked, true);
  assert.ok(qp.items.some(i => i.kind === -1), 'common agents are split from the rest');
  const again = state.messages.pop();
  // Picker order, not click order.
  assert.match(again.opts.detail, /For: Cursor and Codex\./);
  assert.match(again.opts.detail, /--skill grilling --agent cursor --agent codex -y$/);
  assert.deepStrictEqual(state.settings['skillsinator.installFor'], ['cursor', 'codex']);
  assert.ok(!calls.slice(before).some(c => c.cmd === 'npx'), 'nothing runs until Install');

  // The saved choice is used next time; the exit code says it worked.
  state.answers.push('Install');
  panel.receive({ type: 'install', scope: 'project' });
  await wait(20);
  const npx = calls.slice(before).find(c => c.cmd === 'npx');
  assert.deepStrictEqual(flags(npx.args), ['cursor', 'codex']);
  assert.strictEqual(npx.cwd, project);
  const done = state.messages.pop();
  assert.match(done.text, /Installed grilling for this project .*Start a new session in Cursor and Codex/);
  assert.deepStrictEqual(done.buttons, []);

  // A failed run is reported as a failure.
  npxCode = 1;
  state.answers.push('Install');
  panel.receive({ type: 'install', scope: 'project' });
  await wait(20);
  assert.match(state.messages.pop().text, /didn't install/);
  npxCode = 0;

  // Cancelling the picker keeps the choice; unknown saved values are dropped.
  state.settings['skillsinator.installFor'] = ['nope', 'github-copilot'];
  state.answers.push('Change Agents…');
  before = calls.length;
  panel.receive({ type: 'install', scope: 'project' });
  await wait(20);
  assert.match(state.messages.pop().opts.detail, /For: GitHub Copilot\..*--agent github-copilot -y$/s);
  state.settings['skillsinator.installFor'] = ['claude-code'];
});

test('Details shows skills.sh audits, and a flagged one is named in the install confirmation', async () => {
  globalThis.fetch = async url => {
    assert.ok(String(url).startsWith('https://skills.sh/api/v1/skills/audit/mattpocock%2Fskills/grilling'));
    return { ok: true, status: 200, json: async () => ({ audits: [
      { provider: 'Snyk', status: 'fail', riskLevel: 'HIGH', summary: 'Sends files somewhere.', categories: ['DATA_EXFILTRATION'] },
      { provider: 'Socket', status: 'pass', summary: 'No alerts' }
    ] }) };
  };
  await api.showRemote({ name: 'grilling', source: 'mattpocock/skills', installs: 400 });
  await wait(30);
  const s = lastPosted();
  assert.strictEqual(s.phase, 'ready');
  assert.strictEqual(s.audit.found, true);
  assert.deepStrictEqual(s.audit.flagged, ['Snyk']);

  const panel = state.panels[state.panels.length - 1];
  panel.receive({ type: 'openAudit' });
  assert.strictEqual(state.external.pop(), 'https://skills.sh/mattpocock/skills/grilling');

  // Cancel at the confirmation.
  panel.receive({ type: 'install', scope: 'project' });
  await wait(10);
  const ask = state.messages.pop();
  assert.strictEqual(ask.kind, 'warning');
  assert.match(ask.opts.detail, /^skills\.sh security audits flag it: Snyk \(high risk\)\./);
});
