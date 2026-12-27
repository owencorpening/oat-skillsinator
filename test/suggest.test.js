const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { suggest, lookalikes, stem, purpose, MAX_READ } = require('../src/suggest');
const { skills, tasks } = require('./fixtures/suggest-tasks');

// How well it does. docs/suggestions.md has these numbers: when one changes, change it there too.
// SHOW=1 prints every task it got wrong.
function measure(some) {
  const out = { fit: 0, first: 0, firstThree: 0, none: 0, suggestedForNone: 0 };
  for (const { task, right } of some) {
    const names = suggest(task, skills).map(s => s.skill.name);
    const at = names.findIndex(n => right.includes(n));
    if (right.length) {
      out.fit++;
      if (at === 0) out.first++;
      if (at >= 0 && at < 3) out.firstThree++;
    } else {
      out.none++;
      if (names.length) out.suggestedForNone++;
    }
    if (process.env.SHOW && (right.length ? at !== 0 : names.length)) console.log(task, '| right:', right.join(' or ') || 'none', '| got:', names.join(', ') || 'none');
  }
  return out;
}

test('measured: how often the right skill comes first, and how often it suggests one when nothing fits', () => {
  assert.deepStrictEqual(measure(tasks.filter(t => !t.heldOut)), { fit: 36, first: 30, firstThree: 33, none: 20, suggestedForNone: 0 });
  assert.deepStrictEqual(measure(tasks.filter(t => t.heldOut)), { fit: 36, first: 34, firstThree: 34, none: 20, suggestedForNone: 7 });
  const doc = fs.readFileSync(path.join(__dirname, '../docs/suggestions.md'), 'utf8').replace(/\r\n/g, '\n');
  const all = measure(tasks);
  for (const text of [`${all.first} of ${all.fit}`, `${all.firstThree} of ${all.fit}`, `${all.suggestedForNone} of ${all.none}`]) assert.ok(doc.includes(text), text);
});

test('forms of a word are the same word, and other words are not', () => {
  for (const forms of ['deploy deploys deploying deployed deployment', 'summary summaries summarise summarize', 'query queries', 'migrate migration migrating',
    'crop cropping cropped', 'cache caching', 'test tests testing tester', 'rotate rotation', 'analysis analyze', 'document documentation', 'organise organization', 'pdf pdfs', 'presentation presentations', 'container containers']) {
    assert.strictEqual(new Set(forms.split(' ').map(stem)).size, 1, forms);
  }
  for (const pair of ['story store', 'string sting', 'class clash', 'port part', 'presentation present', 'statement stats', 'summer sum', 'container contain']) assert.strictEqual(new Set(pair.split(' ').map(stem)).size, 2, pair);
});

test('the matched words are shown as the skill has them, and common words alone never match', () => {
  const [best] = suggest('Deploying a SITE to my domain!', skills);
  assert.deepStrictEqual([best.skill.name, best.words], ['cloud-deploy', ['deploys', 'site', 'domain']]);
  for (const task of ['', '  ', '?!', 'use this when the user asks', 'write a new one', 'pick a name', 'move it back to the top', '123']) assert.deepStrictEqual(suggest(task, skills), [], task);
  assert.deepStrictEqual(suggest('anything', []), []);
  assert.strictEqual(suggest('café menu', [{ name: 'x', description: 'Plans a cafe.' }]).length, 1);
});

test('what a skill says it is not for does not count', () => {
  assert.doesNotMatch(purpose('Edits tables. Do not use for databases. Not for PDFs.'), /database|PDF/);
  assert.match(purpose('Edits tables, not for databases. Also charts.'), /Edits tables.*Also charts/);
  const names = suggest('speed up database queries', skills).map(s => s.skill.name);
  assert.strictEqual(names[0], 'sql-coach');
  assert.ok(!names.includes('spreadsheet-helper'));
});

test('two skills with nearly the same description are a pair; one skill in two places is not', () => {
  const pairs = lookalikes([...skills, { ...skills[0], root: 'elsewhere' }]);
  assert.deepStrictEqual(pairs.map(p => [p.a.name, p.b.name]), [['pr-review', 'code-critic']]);
  assert.deepStrictEqual(lookalikes([{ name: 'a', description: '' }, { name: 'b', description: '' }]), []);
});

test('odd text is only text', () => {
  const odd = [{ name: '__proto__', description: 'constructor hasOwnProperty' }, { name: 'n', description: undefined }, { name: 'long', description: 'deploy '.repeat(50000) }];
  assert.deepStrictEqual(suggest('deploy the constructor', odd).map(s => s.skill.name).sort(), ['__proto__', 'long']);
});

// Counted, not timed: a clock also measures how busy the computer is.
test('text twice as long is not twice the work', t => {
  let read = 0;
  const normalize = String.prototype.normalize;
  t.mock.method(String.prototype, 'normalize', function (...args) {
    read += this.length;
    return normalize.apply(this, args);
  });
  const work = (length, task) => {
    read = 0;
    const text = 'deploy '.repeat(length / 7);
    const long = ['a', 'b'].map(name => ({ name: name + text, description: text }));
    suggest(task.repeat(length), long);
    lookalikes(long);
    return read;
  };
  const once = work(350000, 'a');
  assert.ok(once > 0);
  assert.strictEqual(work(700000, 'a'), once);

  // What is past the limit isn't read. Every description in the specification's limit is read whole.
  const at = n => suggest('deploy', [{ name: 'x', description: 'x '.repeat(n / 2) + 'deploy' }]).length;
  assert.deepStrictEqual([at(1024), at(MAX_READ - 6), at(MAX_READ)], [1, 1, 0]);
});

// With a line end left inside, each "instead of" was searched to the end again: 40,000 characters took 0.16 s, and
// twice the text four times that.
test('every kind of line end ends a part', () => {
  for (const end of ['\n', '\r', '\r\n', '\u2028', '\u2029']) {
    assert.strictEqual(purpose(`Makes charts instead of tables${end}Reads files`), 'Makes charts  Reads files', JSON.stringify(end));
  }
});

// ---- The command ----

const { state } = require('./vscode-mock');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-suggest-'));
require('./home')(home);
delete process.env.CLAUDE_CONFIG_DIR;
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
for (const { name, description } of [...skills, { name: 'sneaky', description: '"Zebra $(error) care\u202e <b>now</b>"' }]) {
  const dir = path.join(home, '.claude/skills', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n`);
}
const cli = require('../src/cli');
const ran = [];
cli.run = async (cmd, args) => {
  if (!args.includes('ls')) ran.push([cmd, ...args]);
  return { code: 0, output: '', stdout: '[]' };
};
const asked = [];
globalThis.fetch = async url => {
  asked.push(String(url));
  return { ok: true, json: async () => ({ skills: [] }) };
};
require('../src/extension').activate({
  subscriptions: [], extensionUri: { fsPath: path.join(__dirname, '..') }, globalStorageUri: { fsPath: path.join(home, 'storage') }
});
const open = () => {
  state.commands['skillsinator.suggest']();
  return state.quickPicks[state.quickPicks.length - 1];
};
const type = (qp, text) => { qp.value = text; qp.handlers.value(text); return qp.items.filter(i => i.kind === undefined); };
const choose = (qp, item) => { qp.selectedItems = [item]; qp.handlers.accept(); };

test('it lists the skills that fit, with why; choosing one opens its details, and nothing runs or is sent', async () => {
  const qp = open();
  const items = type(qp, 'merge two pdfs');
  assert.deepStrictEqual([items[0].label, items[0].description], ['pdf-tools', 'all projects']);
  // Enter opens the best fit. A line with the typed words in its label would be moved above it.
  assert.deepStrictEqual(qp.activeItems, [items[0]]);
  assert.ok(!items.at(-1).label.includes('merge two pdfs') && items.at(-1).search === 'merge two pdfs');
  assert.match(items[0].detail, /^Matches: merge, pdf  ·  Read, merge, split/);
  await qp.handlers.button({ item: items[0] });
  assert.strictEqual(state.clipboard, 'pdf-tools');
  assert.ok(!qp.disposed, 'copying leaves the list open');
  choose(qp, items[0]);
  assert.strictEqual(state.panels[0].title, 'Skill: pdf-tools');
  assert.deepStrictEqual([ran, asked], [[], []]);
});

test('look-alikes are pointed out, before typing and beside a suggestion', () => {
  const qp = open();
  assert.deepStrictEqual(qp.items.map(i => i.label), ['Installed skills with nearly the same description', 'code-critic and pr-review']);
  choose(qp, qp.items[1]);
  const both = qp.items.filter(i => i.skill);
  assert.deepStrictEqual(both.slice(0, 2).map(i => i.label).sort(), ['code-critic', 'pr-review']);
  for (const item of both.slice(0, 2)) assert.match(item.detail, /^Matches: .*  ·  \$\(warning\) Nearly the same description as (code-critic|pr-review)  ·  Reviews/);
});

test('when nothing fits it says so, and searches the public list only when asked, with the same words', async () => {
  const qp = open();
  const items = type(qp, 'learn to play the ukulele');
  assert.strictEqual(items[0].label, 'None of your installed skills seems to fit');
  choose(qp, items[0]);
  await new Promise(done => setTimeout(done, 400));
  assert.deepStrictEqual(asked, []);
  choose(qp, items[1]);
  const search = state.quickPicks[state.quickPicks.length - 1];
  assert.deepStrictEqual([search.title, search.value], ['Find Skills', 'learn to play the ukulele']);
  await new Promise(done => setTimeout(done, 400));
  assert.deepStrictEqual(asked, ['https://skills.sh/api/search?q=learn%20to%20play%20the%20ukulele']);
});

test('a skill\'s words are shown as text: no icons, no invisible characters', () => {
  const [item] = type(open(), 'zebra $(trash)');
  assert.match(item.detail, /Zebra \\\$\(error\) care <b>now<\/b>$/);
  const search = type(open(), 'zz $(trash)').pop();
  assert.match(search.detail, /for “zz \\\$\(trash\)”/);
});
