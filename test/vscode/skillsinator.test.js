// Skillsinator in a real VS Code. Run: npm run test:vscode (README). The tests of one window run in
// order and build on each other. Everything in them is made up.
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { after, afterEach, before, describe, test } = require('node:test');
const { openWindow, until, VERSION } = require('./window');
const manifest = require('../../package.json');

const skill = (name, description = `The ${name} skill, made up.`) => `---\nname: ${name}\ndescription: ${description}\n---\n\nDo the thing.\n`;
const HOSTILE = '<img src=x onerror="document.title=\'ran\'"><script>document.title=\'ran\'</script> **bold** [go](command:workbench.action.quit) $(trash) &lt;b&gt;';
const SECRET = 'made-up-secret-value';

const check = (name, run) => test(name, { timeout: 120000 }, run);

// One window for the tests inside. A picture of it at each failure goes to test/vscode/failures (CI keeps it).
let win;
function inWindow(name, setup, tests) {
  describe(`${name} (VS Code ${VERSION})`, () => {
    before(async () => {
      win = await openWindow(setup);
      await win.ask(vscode => vscode.commands.executeCommand('workbench.view.extension.skillsinator'));
    }, { timeout: 300000 });
    afterEach(async t => {
      if (t.passed !== false || !win) return;
      console.log(win.report());
      const dir = path.join(__dirname, 'failures');
      fs.mkdirSync(dir, { recursive: true });
      await win.page.screenshot({ path: path.join(dir, `${VERSION}-${t.name.replace(/\W+/g, '-')}.png`) }).catch(() => {});
    });
    after(async () => {
      const { logged } = win || {};
      const forbidden = logged ? logged('forbidden.log') : [];
      for (const { args, by } of logged ? logged('others.log') : []) console.log(`Not Skillsinator's: git ${args.join(' ')}, by ${by}`);
      await win?.close();
      win = undefined;
      assert.deepEqual(forbidden, [], 'the real npx, the real git or the network was asked for');
    });
    tests();
  });
}

const names = async () => (await win.rows()).map(r => r.text);
const shows = (what, wanted) => until(what, async () => {
  const now = await names();
  if (wanted.length === now.length && wanted.every((w, i) => (w instanceof RegExp ? w.test(now[i]) : w === now[i]))) return true;
  throw new Error(`the list has ${JSON.stringify(now)}`);
});

inWindow('no folder open, and no skills', {}, () => {
  check('the extension starts, and every command exists and has a title', async () => {
    const found = await until('Skillsinator is active', () => win.ask(async (vscode, id) => {
      const it = vscode.extensions.getExtension(id);
      return it && it.isActive && { all: await vscode.commands.getCommands(true), titles: it.packageJSON.contributes.commands };
    }, `${manifest.publisher}.${manifest.name}`));
    for (const { command, title } of manifest.contributes.commands) {
      assert.ok(found.all.includes(command), `${command} is not there`);
      assert.match(found.titles.find(c => c.command === command).title, /^[A-Z]/);
      assert.ok(title.trim());
    }
  });

  check('the empty view says so and offers Find Skills', async () => {
    const welcome = win.page.locator('.sidebar .welcome-view-content');
    await until('the welcome text', async () => /No skills installed yet/.test(await welcome.innerText()));
    assert.match(await welcome.innerText(), /nothing installs without your OK/);
    await welcome.getByText('Find Skills').click();
    await until('Find Skills opens', async () => /Find Skills/.test(await win.picker.innerText()));
    await win.page.keyboard.press('Escape');
  });

  check('the first skill appears although its folder was not there before, and goes again', async () => {
    assert.equal(fs.existsSync(win.at('home/.claude')), false);
    win.write('home/.claude/skills/first/SKILL.md', skill('first'));
    await shows('the first skill', [/^All projects 1$/, /^Source not recorded 1$/]);
    fs.rmSync(win.at('home/.claude/skills/first'), { recursive: true });
    await until('the welcome text is back', async () => /No skills installed yet/.test(await win.page.locator('.sidebar .welcome-view-content').innerText()));
  });
});

inWindow('two folders open, with skills and MCP servers', {
  open: 'work/both.code-workspace',
  results: [{ skillId: 'made-up-forms', source: 'example-owner/skills', installs: 5200 }, { skillId: 'made-up-charts', source: 'example-owner/skills', installs: 3 }],
  files: {
    'work/both.code-workspace': JSON.stringify({ folders: [{ path: 'one' }, { path: 'two' }] }),
    'work/one/.claude/skills/tidy/SKILL.md': skill('tidy'),
    'work/one/.claude/skills/old/SKILL.md': skill('old'),
    'work/one/README.md': '# One\n',
    'work/two/README.md': '# Two\n',
    'home/.claude/skills/hostile/SKILL.md': skill('hostile', HOSTILE),
    'home/.claude/skills/hostile/run.sh': '#!/bin/sh\necho hello\n',
    'home/.claude/skills/hostile/notes.md': 'Notes.\n',
    // If anything starts one of these, it leaves a mark. Every way a server can be set up.
    'home/.claude.json': root => JSON.stringify({ mcpServers: { files: { command: path.join(root, 'bin/server'), args: ['--key', SECRET], env: { API_KEY: SECRET } } } }),
    'user/User/mcp.json': root => JSON.stringify({ servers: { editor: { command: path.join(root, 'bin/server'), env: { TOKEN: SECRET } } } }),
    'work/one/.mcp.json': JSON.stringify({ mcpServers: { web: { type: 'http', url: `https://mcp.example.com/x?key=${SECRET}`, headers: { Authorization: SECRET } } } }),
    'bin/server': root => `#!/bin/sh\necho '"an MCP server was started"' >> '${root}/log/forbidden.log'\n`
  }
}, () => {
  before(async () => {
    fs.chmodSync(win.at('bin/server'), 0o755);
    // VS Code misses what changes on disk in its first seconds. These tests start when it looks.
    await win.ask(vscode => {
      global.seen = false;
      vscode.workspace.createFileSystemWatcher('**/probe*').onDidCreate(() => { global.seen = true; });
    });
    const probes = [];
    await until('VS Code watches the folders', async () => {
      probes.push(`work/two/probe${probes.length}`);
      win.write(probes.at(-1), '');
      await new Promise(done => setTimeout(done, 400));
      return win.ask(() => global.seen);
    }, 60000);
    for (const file of probes) fs.rmSync(win.at(file));
  }, { timeout: 90000 });

  check('the view fills: a heading for all projects and for each folder that has skills', async () => {
    await shows('the headings', [/^All projects 1$/, /^Source not recorded 1$/, /^one 2$/, /^Source not recorded 2$/, /^MCP servers 3$/]);
  });

  check('a skill added to a folder that had none appears, and a deleted one goes', async () => {
    win.write('work/two/.claude/skills/second/SKILL.md', skill('second'));
    await shows('the new heading', [/^All projects/, /^Source/, /^one 2$/, /^Source/, /^two 1$/, /^Source/, /^MCP servers/]);
    fs.rmSync(win.at('work/one/.claude/skills/old'), { recursive: true });
    await shows('one skill less', [/^All projects/, /^Source/, /^one 1$/, /^Source/, /^two 1$/, /^Source/, /^MCP servers/]);
  });

  check('with one folder left, its skills are under "This project"', async () => {
    await win.ask(vscode => vscode.workspace.updateWorkspaceFolders(1, 1));
    await shows('the headings', [/^All projects 1$/, /^Source/, /^This project 1$/, /^Source/, /^MCP servers 3$/]);
  });

  check('MCP servers are listed with no secret, and none is started', async () => {
    await win.expand('MCP servers');
    await until('the three servers', async () => (await names()).length === 8);
    const list = (await names()).slice(-3).join('\n');
    for (const name of ['files', 'web', 'editor']) assert.match(list, new RegExp(`^${name}\\b`, 'm'));
    assert.match(list, /^web.*web address/m);
    await until('the tip', async () => {
      await win.page.mouse.move(700, 500);
      await win.row('files').hover();
      return until('it shows', async () => /API_KEY/.test(await win.page.locator('.monaco-hover:visible').last().innerText({ timeout: 500 })), 3000);
    });
    assert.ok(!(await win.page.content()).includes(SECRET));
    assert.deepEqual(win.logged('forbidden.log'), []);
  });

  // By keyboard from here on: Tab until the page's focus is on something with these words.
  const focused = page => page.evaluate(() => { const e = document.activeElement; return document.hasFocus() && e !== document.body ? e.innerText.trim() : ''; });
  async function tabTo(page, words) {
    const seen = [];
    for (let i = 0; i < 40; i++) {
      seen.push(await focused(page));
      if (words.test(seen.at(-1))) return seen;
      await win.page.keyboard.press('Tab');
      await new Promise(done => setTimeout(done, 40));
    }
    throw new Error(`Tab never reached ${words}. It went to ${JSON.stringify(seen)}`);
  }

  // Clicks a skill. Its SKILL.md opens and takes the focus a moment later, so this waits for that.
  async function openRow(name) {
    await win.row(name).click();
    await until(`${name}/SKILL.md is open`, () => win.ask((vscode, end) => vscode.window.activeTextEditor?.document.fileName.endsWith(end), `${name}/SKILL.md`));
  }

  check('Details opens, shows a hostile description as text, and its buttons work by keyboard', async () => {
    const problems = [];
    win.page.on('console', m => { if (/Content Security Policy|TrustedHTML/i.test(m.text())) problems.push(m.text()); });
    await win.row('Source not recorded').click();
    await openRow('hostile');
    await win.command('Skills: Details');
    const page = await win.details();
    await until('the review', () => page.locator('.actions button').first().isVisible());
    const icon = await win.page.evaluate(() => {
      const label = [...document.querySelectorAll('.tab .monaco-icon-label')].find(e => /^\s*Skill:/.test(e.innerText));
      // Newer versions have an element for it, older ones a ::before.
      const own = label.querySelector('.monaco-icon-label-iconpath');
      return (own ? getComputedStyle(own) : getComputedStyle(label, '::before')).backgroundImage;
    });
    assert.match(icon, /skills-(dark|light)\.svg/, 'the tab has its icon');
    assert.equal(await page.locator('.description').innerText(), HOSTILE);
    assert.equal(await page.locator('img, iframe, main script').count(), 0);
    assert.match(await page.locator('body').innerText(), /3 files, /);
    const seen = await tabTo(page, /^Open SKILL\.md$/);
    assert.ok(seen.some(t => /scripts? or programs?|can run code/i.test(t)), `the summary's lines are on the way: ${JSON.stringify(seen)}`);
    await win.page.keyboard.press('Enter');
    await until('SKILL.md is open', () => win.ask(vscode => vscode.window.activeTextEditor?.document.fileName.endsWith('hostile/SKILL.md')));
    assert.deepEqual(problems.filter(t => /skillsinator|details\.(js|css)/i.test(t)), []);
  });

  check('Details keeps to its security policy: no script, picture or request of a stranger gets through', async () => {
    await win.command('Skills: Details');
    const page = await win.details();
    const blocked = await page.evaluate(async () => {
      const found = [];
      document.addEventListener('securitypolicyviolation', e => found.push(e.effectiveDirective));
      const add = (tag, set) => document.body.append(Object.assign(document.createElement(tag), set));
      add('script', { textContent: 'window.ran = true' });
      add('img', { src: 'https://example.com/x.png' });
      add('iframe', { src: 'https://example.com/' });
      add('style', { textContent: 'body{color:red}' });
      add('div', { innerHTML: '<b onclick="window.ran = true" id="inline">x</b>' });
      document.getElementById('inline').click();
      const request = await fetch('https://example.com/').then(() => 'answered', () => 'refused');
      await new Promise(done => setTimeout(done, 300));
      return { found: [...new Set(found)].sort(), ran: !!window.ran, request };
    });
    assert.deepEqual(blocked, { found: ['connect-src', 'frame-src', 'img-src', 'script-src-attr', 'script-src-elem', 'style-src-elem'], ran: false, request: 'refused' });
    await win.ask(vscode => vscode.commands.executeCommand('workbench.action.closeActiveEditor'));
  });

  check('writing a SKILL.md shows its problems, and mending it clears them', async () => {
    const file = win.at('work/one/.claude/skills/draft/SKILL.md');
    win.write('work/one/.claude/skills/draft/SKILL.md', '');
    const problems = () => win.ask((vscode, f) => vscode.languages.getDiagnostics(vscode.Uri.file(f)).map(d => ({ line: d.range.start.line, severity: d.severity, source: d.source, code: d.code?.value })), file);
    await win.ask(async (vscode, f) => { await vscode.window.showTextDocument(vscode.Uri.file(f)); }, file);
    await until('the empty file has a problem', async () => (await problems()).length);
    await win.page.keyboard.insertText('---\nname: Not A Name\ndescription: Writes drafts. Use when a draft is needed.\n---\n\nWrite it.\n');
    await until('the name is the problem', async () => (await problems()).some(d => d.line === 1 && d.source === 'skill spec' && d.severity === 0));
    await win.page.locator('.editor-instance .squiggly-error').first().waitFor();
    await win.ask(async vscode => {
      const { document, edit } = { document: vscode.window.activeTextEditor.document, edit: new vscode.WorkspaceEdit() };
      edit.replace(document.uri, document.lineAt(1).range, 'name: draft');
      await vscode.workspace.applyEdit(edit);
    });
    await until('no problem is left', async () => !(await problems()).some(d => d.severity === 0));
    await until('the underline has gone', async () => await win.page.locator('.editor-instance .squiggly-error').count() === 0);
    await win.ask(async vscode => { await vscode.window.activeTextEditor.document.save(); await vscode.commands.executeCommand('workbench.action.closeActiveEditor'); });
    fs.rmSync(path.dirname(file), { recursive: true });
  });

  check('find, review and install by keyboard: the stand-in for npx gets the command, after the OK', async () => {
    const before = win.logged('calls.log').length;
    await win.command('Skills: Find Skills…');
    await win.type('made-up');
    await until('two results', async () => /made-up-forms[\s\S]*made-up-charts/.test(await win.picker.innerText()));
    assert.match(await win.picker.innerText(), /5\.2K installs/);
    fs.writeFileSync(win.at('log/hold-audit'), '');
    await win.type('made-up-forms');
    await until('one result', async () => !/made-up-charts/.test(await win.picker.innerText()) && /made-up-forms/.test(await win.picker.innerText()));
    await until('the arrow keys reach it', async () => {
      if (/^made-up-forms/.test(await win.picker.locator('.monaco-list-row.focused').innerText())) return true;
      await win.page.keyboard.press('ArrowDown');
      return false;
    });
    await win.page.keyboard.press('Enter');
    const page = await win.details();
    await until('the review', () => page.getByRole('button', { name: 'Install for all projects' }).isVisible());
    await page.locator('h1').click();
    await tabTo(page, /^Install for all projects$/);
    // The audits arrive now, and the page is drawn again.
    fs.rmSync(win.at('log/hold-audit'));
    await until('the audits', async () => /Security audits: (?!not known|asking)/i.test(await page.locator('body').innerText()) || /Example Audits/.test(await page.locator('body').textContent()));
    assert.equal(await focused(page), 'Install for all projects', 'the focus is still on the button');
    await win.page.keyboard.press('Enter');
    await until('the question', async () => /Install made-up-forms for all projects\?/.test(await win.dialog.innerText()));
    assert.match(await win.dialog.innerText(), /npx -y skills@[\d.]+ add example-owner\/skills --skill made-up-forms --agent claude-code -y -g/);
    assert.deepEqual(win.logged('calls.log').slice(before).filter(c => c.args.includes('add')), [], 'nothing runs before the OK');
    await win.answer('Install');
    await until('it is installed', () => fs.existsSync(win.at('home/.claude/skills/made-up-forms/SKILL.md')));
    await until('Details says so', async () => /Installed: all projects/.test(await page.locator('body').innerText()));
    const [added] = win.logged('calls.log').filter(c => c.args.includes('add'));
    assert.equal(added.cwd, win.at('home'));
  });

  check('it is in the list, and Remove… takes it away after the OK', async () => {
    await win.ask(vscode => vscode.commands.executeCommand('workbench.action.closeAllEditors'));
    await win.command('Skills: Installed');
    await win.expand('example-owner/skills');
    await openRow('made-up-forms');
    await win.command('Skills: Remove…');
    await until('the question', async () => /Remove made-up-forms from all projects\?/.test(await win.dialog.innerText()));
    await win.answer('Remove');
    await until('it is gone from the disk', () => !fs.existsSync(win.at('home/.claude/skills/made-up-forms')));
    await until('it is gone from the list', async () => !(await names()).some(t => /example-owner/.test(t)));
    assert.equal(win.logged('calls.log').filter(c => c.args.includes('remove')).length, 1);
  });
});
