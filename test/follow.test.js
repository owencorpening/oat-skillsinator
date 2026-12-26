// The Skills view keeps up with the disk (src/follow.js). The stand-in's watchers are as deaf as VS Code's: see
// state.disk() in vscode-mock.js. test/vscode/ checks the same in a real VS Code.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { state, vscode } = require('./vscode-mock');
const cli = require('../src/cli');

cli.run = async () => ({ code: 0, output: '', stdout: '[]' }); // no npx

test('the list follows the disk: a skills folder made later, a skill deleted whole, and settings in a new folder', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-follow-'));
  try {
    require('./home')(home);
    delete process.env.CLAUDE_CONFIG_DIR;
    delete process.env.COPILOT_HOME;
    state.workspaceFolders = null;
    const context = { subscriptions: [], extensionUri: vscode.Uri.file(path.join(__dirname, '..')), globalStorageUri: vscode.Uri.file(path.join(home, 'User', 'globalStorage', 'x')) };
    const { tree } = require('../src/extension').activate(context);
    const names = () => tree.skills.map(s => s.name).join();
    const soon = async (what, ask) => {
      for (let i = 0; i < 60 && !ask(); i++) await new Promise(done => setTimeout(done, 50));
      assert.ok(ask(), what);
    };
    const folder = path.join(home, '.claude', 'skills', 'late');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'SKILL.md'), '---\nname: late\ndescription: Late.\n---\n');
    state.disk('create', path.join(home, '.claude'));
    await soon('the first skill, in a folder that was not there', () => names() === 'late');

    fs.rmSync(folder, { recursive: true });
    state.disk('delete', folder);
    await soon('a deleted skill goes', () => names() === '');

    const file = path.join(home, '.cursor', 'mcp.json');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, '{"mcpServers":{"late":{"command":"x"}}}');
    state.disk('create', path.dirname(file));
    await soon('MCP settings in a folder that was not there', () => tree.mcp.servers.some(s => s.name === 'late'));

    // Made while VS Code didn't look, and seen through another refresh: from then on it is watched.
    fs.rmSync(path.join(home, '.claude'), { recursive: true });
    state.disk('delete', path.join(home, '.claude', 'skills'));
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'SKILL.md'), '---\nname: missed\ndescription: Missed.\n---\n');
    await state.commands['skillsinator.refresh']();
    assert.equal(names(), 'missed');
    fs.rmSync(folder, { recursive: true });
    state.disk('delete', folder);
    await soon('it is watched', () => names() === '');

    // A change VS Code never told of shows when the window gets the focus again.
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'SKILL.md'), '---\nname: untold\ndescription: Untold.\n---\n');
    state.on.windowState({ focused: false });
    await new Promise(done => setTimeout(done, 400));
    assert.equal(names(), '');
    state.on.windowState({ focused: true });
    await soon('seen on coming back', () => names() === 'untold');

    // A watcher left behind would hear this twice, and go on after the extension has stopped.
    context.subscriptions.forEach(s => s.dispose());
    assert.deepEqual(state.watchers, []);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
