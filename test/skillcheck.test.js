// How VS Code shows the checks: while editing, by command, and when turned off.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { vscode, state } = require('./vscode-mock');

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-check-')));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
process.env.HOME = root; // no real skills are listed
delete process.env.CLAUDE_CONFIG_DIR;
const skill = (name, description, body = '') => `---\nname: ${name}\ndescription: ${description}\n---\n${body}`;
const GOOD = 'Makes charts. Use when the user asks for a chart.';
const doc = (file, text, scheme = 'file') => ({ uri: { fsPath: file, scheme, toString: () => scheme + '://' + file }, getText() { return this.text; }, text });
const shown = file => state.problems.get(file) && state.problems.get(file).list.map(d => d.code.value);
const wait = ms => new Promise(done => setTimeout(done, ms));

// Every program the extension would run.
const ran = [];
require('../src/cli').run = async (...args) => { ran.push(args); return { code: 0, stdout: '[]', output: '' }; };

const file = path.join(root, 'my-skill', 'SKILL.md');
fs.mkdirSync(path.dirname(file));
const open = doc(file, skill('other', GOOD));
state.documents = [open, doc(path.join(root, 'README.md'), '# No frontmatter')];
state.viewVisible = false;
const storage = path.join(root, 'storage');
fs.mkdirSync(path.join(storage, 'reviews/x'), { recursive: true });
require('../src/extension').activate({ subscriptions: [], globalStorageUri: { fsPath: storage }, extensionUri: { fsPath: path.join(__dirname, '..') } });

test('an open SKILL.md is checked, no other file is, and nothing is run', async () => {
  assert.deepStrictEqual([...state.problems.keys()], [file]);
  const [d] = state.problems.get(file).list;
  assert.deepStrictEqual([d.severity, d.source, d.code.value, d.range.line, d.range.start], [vscode.DiagnosticSeverity.Error, 'skill spec', 'name-folder', 1, 6]);
  assert.match(d.code.target.toString(), /docs\/skill-checks\.md#name-folder$/);
  for (const d2 of [doc(path.join(root, 'skill.md'), 'x'), doc(path.join(root, 'x/SKILL.md'), 'x', 'git'), doc(path.join(root, 'MY-SKILL.md'), 'x')]) {
    state.on.open(d2);
    state.on.change({ document: d2 });
  }
  await wait(350);
  assert.strictEqual(state.problems.size, 1);
  assert.deepStrictEqual(ran, []);
  assert.ok(fs.existsSync(path.join(storage, 'reviews/x')), 'other startup work waits');
});

test('it follows typing, and closing the file clears it', async () => {
  open.text = skill('my-skill', 'Create map videos', '[x](none.md)');
  state.on.change({ document: open });
  await wait(350);
  assert.deepStrictEqual(shown(file), ['description-when', 'link-missing']);
  assert.deepStrictEqual(state.problems.get(file).list.map(d => d.severity), [2, 1]);
  state.on.change({ document: open });
  state.on.close(open);
  await wait(350);
  assert.strictEqual(shown(file), undefined, 'a check that was waiting does not bring it back');
});

test('the setting turns it off and on again', async () => {
  const set = on => { state.settings['skillsinator.checkSkills'] = on; state.on.config({ affectsConfiguration: k => k === 'skillsinator.checkSkills' }); };
  state.on.open(open);
  assert.strictEqual(state.problems.size, 1);
  set(false);
  state.on.open(open);
  state.on.change({ document: open });
  await wait(350);
  assert.strictEqual(state.problems.size, 0);
  set(true);
  assert.strictEqual(state.problems.size, 1);
  state.on.close(open);
});

test('the command checks a folder of skills, counts, and changes no file', async () => {
  const dir = path.join(root, 'set');
  const files = { 'good/SKILL.md': skill('good', GOOD), 'bad/SKILL.md': skill('Bad', 'Maps'), 'plain/SKILL.md': 'x' };
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  state.documents = [];
  state.answers.push('Show Problems');
  await state.commands['skillsinator.check'](vscode.Uri.file(dir));
  assert.deepStrictEqual(shown(path.join(dir, 'bad/SKILL.md')), ['name-characters', 'name-folder', 'description-when']);
  assert.deepStrictEqual(shown(path.join(dir, 'plain/SKILL.md')), ['frontmatter-missing']);
  assert.strictEqual(state.messages[0].text, 'Checked 3 skills. 2 have something to look at: 3 errors against the specification, 1 of advice.');
  assert.deepStrictEqual(state.executed.at(-1), ['workbench.actions.view.problems']);
  for (const [f, text] of Object.entries(files)) assert.strictEqual(fs.readFileSync(path.join(dir, f), 'utf8'), text);
  // Closing one the command checked keeps what is on disk; deleting one clears it.
  state.on.close(doc(path.join(dir, 'plain/SKILL.md'), 'unsaved'));
  assert.deepStrictEqual(shown(path.join(dir, 'plain/SKILL.md')), ['frontmatter-missing']);
  state.on.deleteFiles({ files: [vscode.Uri.file(path.join(dir, 'bad'))] });
  assert.strictEqual(shown(path.join(dir, 'bad/SKILL.md')), undefined);
  // One skill, by its SKILL.md and from the Skills view.
  state.messages.length = 0;
  await state.commands['skillsinator.check'](vscode.Uri.file(path.join(dir, 'good/SKILL.md')));
  await state.commands['skillsinator.check']({ skill: { folder: path.join(dir, 'good') } });
  assert.deepStrictEqual(state.messages.map(m => m.text), Array(2).fill('Checked 1 skill: no problems found.'));
  assert.deepStrictEqual(ran, []);
});

test('the command asks for a folder, and says when there is no skill in it', async () => {
  state.messages.length = 0;
  await state.commands['skillsinator.check']();
  assert.strictEqual(state.dialogs.length, 1);
  assert.deepStrictEqual(state.messages, [], 'closing the dialog does nothing');
  state.pickedFolder = path.join(root, 'empty');
  fs.mkdirSync(state.pickedFolder);
  await state.commands['skillsinator.check']();
  assert.match(state.messages[0].text, /There is no SKILL\.md in "empty"/);
  if (process.platform !== 'linux') return; // skill.md and SKILL.md are one file elsewhere
  fs.writeFileSync(path.join(state.pickedFolder, 'skill.md'), 'x');
  await state.commands['skillsinator.check']();
  assert.match(state.messages[1].text, /Rename it to SKILL\.md/);
});

test('the skills CLI first runs when the Skills view is shown', async () => {
  assert.deepStrictEqual(ran, []);
  state.showView();
  await wait(20);
  assert.ok(ran.length > 0);
  assert.ok(!fs.existsSync(path.join(storage, 'reviews')));
});
