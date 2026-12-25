const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { reviewFolder } = require('../src/review');
const { RULES } = require('../src/lint');
const { summarize, readFacts, FOR_READER } = require('../src/summary');
const { installedOn } = require('../src/inventory');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-summary-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;
// files: { path: text } in a new repository. Returns its folder.
function repo(files) {
  const dir = path.join(root, 'r' + n++);
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return dir;
}
const md = (body = '', extra = '') => `---\nname: tidy\ndescription: Tidies. Use when the user asks for it.\n${extra}---\n${body}\n`;
const MIT = 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\n';
function remote(files, more = {}) {
  const dir = repo(files);
  const folder = path.join(dir, 'skills/tidy');
  return summarize(Object.assign({ review: reviewFolder(folder), facts: readFacts(folder, dir), source: 'a/b', installs: 5000, changed: '2026-02-03' }, more));
}
const line = (s, key) => s.lines.find(l => l.key === key);

test('every skill check has words for a reader', () => {
  for (const rule of Object.keys(RULES)) if (rule !== 'link-missing') assert.ok(FOR_READER[rule], rule);
});

test('a skill with no findings is not called safe or good, and missing facts are not known', () => {
  const s = remote({ 'skills/tidy/SKILL.md': md() }, { installs: null, changed: '' });
  assert.strictEqual(s.headline, 'Nothing found to look at, 3 not known.');
  assert.match(s.limits, /^Nothing here says the skill is safe or works well\./);
  for (const key of ['audits', 'changed', 'popularity']) assert.strictEqual(line(s, key).state, 'unknown', key);
  const text = s.lines.map(l => [l.title, ...l.why].join(' ')).join(' ') + s.headline;
  assert.doesNotMatch(text, /\b(is safe|trusted|score|grade|passed)\b/i);
});

test('installs are popularity: they change neither the state nor the headline', () => {
  const files = { 'skills/tidy/SKILL.md': md() };
  const few = remote(files, { installs: 3 });
  const many = remote(files, { installs: 3e6 });
  assert.strictEqual(few.headline, many.headline);
  assert.strictEqual(line(few, 'popularity').state, 'fact');
  assert.strictEqual(line(many, 'popularity').state, 'fact');
  assert.match(line(many, 'popularity').why[0], /not whether it's good or safe/);
});

test('links: outside the skill folder, missing, and inside; each file once', () => {
  const s = remote({
    'skills/tidy/SKILL.md': md('[a](../../docs/a.md) [again](../../docs/a.md)\n[b](gone.md) [c](here.md)'),
    'skills/tidy/here.md': 'x',
    'docs/a.md': 'x'
  });
  assert.strictEqual(line(s, 'links').title, 'Links to files that won\'t be there (2)');
  assert.deepStrictEqual(line(s, 'links').items, ['SKILL.md:5  ../../docs/a.md', 'SKILL.md:6  gone.md']);
  assert.strictEqual(line(s, 'checks').state, 'none');
});

test('a folder named otherwise in the repository is no problem: installing renames it', () => {
  const files = { 'skills/tidy/SKILL.md': md().replace('name: tidy', 'name: other') };
  assert.strictEqual(line(remote(files), 'checks').state, 'none');
  const folder = path.join(repo(files), 'skills/tidy');
  const s = summarize({ review: reviewFolder(folder), facts: readFacts(folder), installed: true });
  assert.strictEqual(line(s, 'checks').state, 'found');
});

test('licence: beside the skill, above it in the repository, stated, unrecognised, none', () => {
  const licence = (files, extra) => line(remote(Object.assign({ 'skills/tidy/SKILL.md': md('', extra) }, files)), 'licence');
  assert.strictEqual(licence({ 'skills/tidy/LICENSE.txt': MIT, LICENSE: 'Apache License\n Version 2.0' }).title, 'Licence: MIT');
  const above = licence({ LICENSE: MIT });
  assert.match(above.why.join(' '), /at the top of the repository/);
  assert.strictEqual(licence({}, 'license: "MIT"\n').title, 'Licence: MIT');
  assert.strictEqual(licence({ LICENSE: 'Ask Bob.' }).title, 'Licence: a file this doesn\'t recognise');
  const none = licence({});
  assert.strictEqual(none.title, 'No licence found');
  assert.strictEqual(none.state, 'fact');
});

test("an installed copy never borrows the project's own licence", () => {
  const dir = repo({ LICENSE: MIT, '.claude/skills/tidy/SKILL.md': md() });
  const folder = path.join(dir, '.claude/skills/tidy');
  const s = summarize({ review: reviewFolder(folder), facts: readFacts(folder), installed: true, installedOn: '2026-01-02' });
  assert.strictEqual(line(s, 'licence').state, 'unknown');
  assert.match(line(s, 'changed').why.join(' '), /installed or updated it on 2026-01-02/);
});

test('audits: waiting, an error, none flagged, and older than the repository', () => {
  const files = { 'skills/tidy/SKILL.md': md() };
  assert.strictEqual(line(remote(files, { audit: { loading: true } }), 'audits').state, 'waiting');
  const failed = line(remote(files, { audit: { found: false, error: "Couldn't reach skills.sh." } }), 'audits');
  assert.deepStrictEqual([failed.state, failed.canAsk], ['unknown', true]);
  const audits = [{ provider: 'Socket', status: 'pass', risk: null, summary: '', categories: [], auditedAt: '2026-01-01', flagged: false }];
  const ok = line(remote(files, { audit: { found: true, page: 'x', audits, flagged: [] } }), 'audits');
  assert.strictEqual(ok.state, 'none');
  assert.match(ok.why.join(' '), /changed since the oldest/);
});

test('text from a skill is shown on one line, capped, with invisible characters written out', () => {
  const s = remote({ 'skills/tidy/SKILL.md': md('', 'license: "a\u202eb' + 'x'.repeat(500) + '"\n') });
  const title = line(s, 'licence').title;
  assert.doesNotMatch(title, /\u202e/);
  assert.ok(title.length < 140);
});

test('the install day comes from the skills CLI lock file, for the same source only', () => {
  const home = repo({ '.agents/.skill-lock.json': JSON.stringify({ skills: { tidy: { source: 'a/b', installedAt: '2026-01-02T03:04:05Z', updatedAt: '2026-02-03T03:04:05Z' } } }) });
  const skill = { scope: 'user', name: 'tidy', folder: '/x/tidy', source: 'a/b' };
  assert.strictEqual(installedOn(skill, home), '2026-02-03');
  assert.strictEqual(installedOn({ ...skill, source: 'c/d' }, home), '');
  assert.strictEqual(installedOn({ ...skill, scope: 'project' }, home), '');
  assert.strictEqual(installedOn({ ...skill, name: 'constructor', folder: '/x/none' }, home), '');
});
