// The checks on a SKILL.md, and how VS Code shows them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { vscode, state } = require('./vscode-mock');
const { RULES, findSkillFiles, lintFile, lintSkill } = require('../src/lint');

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-lint-')));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const folder = path.join(root, 'my-skill');
fs.mkdirSync(path.join(folder, 'references'), { recursive: true });
fs.writeFileSync(path.join(folder, 'references/a b.md'), '');
fs.writeFileSync(path.join(folder, 'references/guide(1).md'), '');

const GOOD = 'Makes charts. Use when the user asks for a chart.';
const skill = ({ name = 'my-skill', description = GOOD, more = '', body = '# Hi\n' } = {}) => `---\nname: ${name}\ndescription: ${description}\n${more}---\n${body}`;
const inFolder = name => path.join(root, name); // need not exist
const lint = (text, dir = folder) => lintSkill(text, { folder: dir });
const rules = (text, dir) => lint(text, dir).map(f => f.rule);
const long = n => 'Use when ' + 'x'.repeat(n - 9);

// rule: { pass: [text or [text, folder name]], fail: [[text, line from 1, folder name]] }
const CASES = {
  'frontmatter-missing': { pass: [skill()], fail: [['# Just text\n', 1], ['', 1], ['\n\n' + skill(), 3], [' ---\nname: a\n---\n', 1]] },
  'frontmatter-unclosed': { pass: [skill()], fail: [['---\nname: my-skill\ndescription: x\n\n# Body\n', 1]] },
  'frontmatter-yaml': {
    pass: [skill({ description: '"Charts: use when asked"' }), skill({ description: '>-\n  Charts: use\n  when asked' }),
      skill({ more: 'metadata:\n  a: "1"\nhooks:\n  - x: y\n' }), skill({ description: 'Use when at https://x.example/' })],
    fail: [[skill({ description: 'Charts: use when asked' }), 3], [skill({ more: 'name: again\n' }), 4], ['---\n- a\n- b\n---\n', 2]]
  },
  'name-missing': { pass: [skill()], fail: [['---\ndescription: ' + GOOD + '\n---\n', 1], [skill({ name: '' }), 2], ['---\n---\n', 1]] },
  'name-length': { pass: [[skill({ name: 'a'.repeat(64) }), 'a'.repeat(64)]], fail: [[skill({ name: 'a'.repeat(65) }), 2, 'a'.repeat(65)]] },
  'name-characters': {
    pass: [skill(), [skill({ name: 'pdf2' }), 'pdf2'], [skill({ name: 'café-noir' }), 'café-noir'], [skill({ name: '123' }), '123'], skill({ name: '"my-skill"' })],
    fail: ['My-skill', 'my skill', 'my_skill', 'my::skill'].map(name => [skill({ name }), 2])
  },
  'name-hyphens': { pass: [skill()], fail: ['-my-skill', 'my-skill-', 'my--skill'].map(name => [skill({ name }), 2]) },
  'name-folder': { pass: [skill()], fail: [[skill({ name: 'other' }), 2]] },
  'name-reserved': { pass: [skill()], fail: [[skill({ name: 'claude-helper' }), 2, 'claude-helper'], [skill({ name: 'use-anthropic' }), 2, 'use-anthropic']] },
  'description-missing': { pass: [skill()], fail: [['---\nname: my-skill\n---\n', 1], [skill({ description: '' }), 3], [skill({ description: '""' }), 3]] },
  'description-length': { pass: [skill({ description: long(1024) }), skill({ description: long(1000) + '😀'.repeat(24) })], fail: [[skill({ description: long(1025) }), 3]] },
  'description-when': {
    pass: [skill(), skill({ description: 'Make charts whenever data is involved' }), skill({ description: 'Create map videos', more: 'when_to_use: The user wants a map\n' }),
      skill({ description: 'Create map videos', more: 'disable-model-invocation: true\n' })],
    fail: [[skill({ description: 'Create map videos' }), 3], [skill({ description: '>\n  Create\n  map videos' }), 3], [skill({ description: 'Create map videos', more: 'disable-model-invocation: false\n' }), 3]]
  },
  'description-tags': { pass: [skill({ description: 'Use when a < b and c > d' })], fail: [[skill({ description: 'Use when <b>asked</b>' }), 3]] },
  'compatibility-length': {
    pass: [skill({ more: 'compatibility: Needs git\n' }), skill({ more: `compatibility: ${'x'.repeat(500)}\n` })],
    fail: [[skill({ more: `compatibility: ${'x'.repeat(501)}\n` }), 4], [skill({ more: 'compatibility:\n' }), 4]]
  },
  'body-length': { pass: [skill({ body: 'x\n'.repeat(500) })], fail: [[skill({ body: 'x\n'.repeat(501) }), 505]] },
  'link-missing': {
    pass: [
      '[a](references/a%20b.md) [b](<references/a b.md>) ![c](./references/a%20b.md#part "Title") [d](references/) [e](references/guide(1).md)',
      '[w](https://x.example/a.md) [m](mailto:a@b.example) [h](#part) [abs](/etc/none.md) [ex](url) [p](path/{name}.md) [q](...)',
      '`[code](none.md)` and ``[a ` b](none.md)``', '```md\n[x](none.md)\n```', '- ```\n  [x](none.md)\n  ```', '~~~\n```\n[x](none.md)\n~~~',
      '<!-- [x](none.md)\n[y](none.md) -->', '[ref][1]\n\n[1]: references/a%20b.md'
    ].map(body => skill({ body })),
    fail: ['[x](none.md)', '![x](img/none.png)', '[x]: scripts/none.py', '[x](<no ne.md>)', '[x](../other/SKILL.md)', '`code` [x](none.md)', '[x](none.md "Title")'].map(body => [skill({ body }), 5])
  }
};

test('a good skill has nothing to say about it, with any line endings', () => {
  for (const text of [skill(), skill().replace(/\n/g, '\r\n'), '\ufeff' + skill()]) assert.deepStrictEqual(lint(text), []);
});

test('every rule has a passing and a failing case', () => {
  assert.deepStrictEqual(Object.keys(CASES).sort(), Object.keys(RULES).sort());
});

for (const [rule, { pass, fail }] of Object.entries(CASES)) {
  test(`rule: ${rule}`, () => {
    for (const item of pass) {
      const [text, name = 'my-skill'] = [].concat(item);
      assert.deepStrictEqual(rules(text, inFolder(name)), [], text.slice(0, 300));
    }
    for (const [text, line, name = 'my-skill'] of fail) {
      const found = lint(text, inFolder(name)).filter(f => f.rule === rule);
      assert.strictEqual(found.length, 1, text.slice(0, 200));
      const [f] = found;
      assert.strictEqual(f.line + 1, line, text.slice(0, 200));
      assert.strictEqual(f.kind, RULES[rule]);
      assert.ok(!f.message.includes('\n') && f.message.length < 260, f.message);
      assert.ok(f.start >= 0 && f.start <= f.end && f.end <= (text.split('\n')[f.line] || '').length);
    }
  });
}

test('the underline is on the name or the link itself, and the message has a fix', () => {
  const [n] = lint(skill({ name: 'My Skill' }));
  assert.deepStrictEqual([n.line, n.start, n.end], [1, 6, 14]);
  assert.match(n.message, /for example "my-skill"/);
  const [l] = lint(skill({ body: 'é `x` [y](none.md) z' }));
  assert.deepStrictEqual([l.start, l.end], [10, 17]);
  assert.match(lint('---\ndescription: ' + GOOD + '\n---\n', inFolder('Cool Skill'))[0].message, /"name: cool-skill"/);
});

test('one mistake gives one message', () => {
  assert.deepStrictEqual(rules('# Nothing'), ['frontmatter-missing']);
  assert.deepStrictEqual(rules(skill({ description: 'a: b: c' })), ['frontmatter-yaml']);
});

test('a cloned repository may have any folder name', () => {
  const clone = inFolder('some-clone');
  fs.mkdirSync(path.join(clone, '.git'), { recursive: true });
  assert.deepStrictEqual(rules(skill(), clone), []);
});

test('very long lines are quick', () => {
  const start = process.cpuUsage(); // not the clock: it runs on while the computer is busy with something else
  for (const piece of ['`', '[', '](', '[a](', '<!--', '](<', '[a]: ', '- ', '[a](b.md) ', '](a(', ': ', '<b ']) {
    lint(skill({ body: piece.repeat(40000) }));
    lint(skill({ description: piece.repeat(20000) }));
  }
  const { user, system } = process.cpuUsage(start);
  assert.ok(user + system < 6000e3, (user + system) / 1e3 + ' ms');
});

test('finding skills: nested ones count, links and .git are not followed', { skip: process.platform === 'win32' }, () => {
  const dir = inFolder('many');
  for (const f of ['a/SKILL.md', 'group/b/SKILL.md', 'c/skill.md', 'node_modules/d/SKILL.md', '.git/e/SKILL.md']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), skill({ name: 'a' }));
  }
  fs.symlinkSync(dir, path.join(dir, 'a/loop'));
  assert.deepStrictEqual(findSkillFiles(dir).map(f => path.relative(dir, f).split(path.sep).join('/')), ['a/SKILL.md', 'group/b/SKILL.md']);
  assert.deepStrictEqual(lintFile(path.join(dir, 'a/SKILL.md')), []);
});

test('the docs explain every rule, and mark it the same way', () => {
  const docs = fs.readFileSync(path.join(__dirname, '../docs/skill-checks.md'), 'utf8').replace(/\r\n/g, '\n');
  for (const [rule, kind] of Object.entries(RULES)) {
    const section = new RegExp(`^### ${rule}\\n\\n\\*\\*(\\w+)`, 'm').exec(docs);
    assert.ok(section, rule);
    assert.strictEqual(section[1], kind === 'spec' ? 'Required' : 'Advice', rule);
  }
});
