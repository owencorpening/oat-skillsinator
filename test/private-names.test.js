// Runs scripts/check-private-names.sh in temporary repos. The names here are
// made up; the real ones are only in the PRIVATE_NAMES secret.
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'check-private-names.sh');
const NAMES = '  zorblat\r\n\nquux(corp|ltd)';
const notWindows = { skip: process.platform === 'win32' ? 'a bash script' : false };
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'skillsinator-names-'));
test.after(() => fs.rmSync(base, { recursive: true, force: true }));

// Nothing of the computer's own git settings, or of the repo the tests run in.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|PRIVATE_NAMES)/.test(k)));
Object.assign(env, { GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C.UTF-8' });

function repo() {
  const dir = fs.mkdtempSync(path.join(base, 'repo-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
    { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  const commit = (message) => { git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', message); return git('rev-parse', 'HEAD'); };
  const check = (more = {}) => {
    const r = spawnSync('bash', [SCRIPT], { cwd: dir, env: { ...env, PRIVATE_NAMES: NAMES, ...more }, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  git('init', '-q');
  write('README.md', 'A public tool.\n');
  commit('Start');
  return { dir, git, write, commit, check };
}

// Found, with where it is, and without showing the name.
function found(r, where) {
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.out, where);
  assert.doesNotMatch(r.out, /zorblat|quux/i);
}
function clean(r) {
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /no private names found/);
}

test('private names: a clean run', notWindows, () => {
  const r = repo().check();
  clean(r);
  assert.match(r.out, /against 2 pattern\(s\)/);
});

test('private names: found in a file, whatever the case, committed or not', notWindows, () => {
  const { write, commit, check } = repo();
  write('note.md', 'one\ntwo ZorBlat\nQuuxLtd\n');
  found(check(), /note\.md: line\(s\) 2,3\n/);
  commit('Add a note');
  found(check(), /note\.md: line\(s\) 2,3\n/);
});

test('private names: found in a file name, which is not shown', notWindows, () => {
  const { write, check } = repo();
  write('docs/zorblat.md', 'fine\n');
  found(check(), /a file path matches/);
});

test('private names: found at the start of a very long commit message', notWindows, () => {
  const { git, check } = repo();
  const file = path.join(base, 'message.txt');
  fs.writeFileSync(file, 'zorblat\n' + 'a clean line\n'.repeat(40000));
  git('commit', '-q', '--amend', '-F', file);
  found(check(), /commit [0-9a-f]{12}: message/);
});

test('private names: found on a line that is not valid UTF-8, and on the lines around it', notWindows, () => {
  const { write, check } = repo();
  write('latin1.txt', Buffer.from('zorblat\ncaf\xe9 zorblat\nfine\nzorblat\n', 'latin1'));
  found(check(), /latin1\.txt: line\(s\) 1,2,4\n/);
  found(check({ LC_ALL: 'C' }), /latin1\.txt: line\(s\) 1,2,4\n/);
});

test('private names: found in what a symbolic link points to', notWindows, () => {
  const { dir, check } = repo();
  fs.symlinkSync('README.md', path.join(dir, 'link'));
  clean(check());
  fs.rmSync(path.join(dir, 'link'));
  fs.symlinkSync('../zorblat/notes', path.join(dir, 'link')); // nothing is there
  found(check(), /link: where the link points/);
});

const root = process.getuid && process.getuid() === 0;
test('private names: a file that cannot be read is no clean run', { skip: notWindows.skip || (root ? 'root can read every file' : false) }, () => {
  const { dir, write, check } = repo();
  write('note.md', 'fine\n');
  fs.chmodSync(path.join(dir, 'note.md'), 0o000);
  const r = check();
  assert.strictEqual(r.code, 2, r.out);
  assert.match(r.out, /note\.md: can't be read/);
  assert.doesNotMatch(r.out, /no private names found/);
});

test('private names: commit messages up to the floor are skipped, later ones are not', notWindows, () => {
  const { write, commit, check } = repo();
  const old = commit('Thanks to zorblat');
  found(check(), new RegExp(`commit ${old.slice(0, 12)}: message`));
  write('scripts/private-names-floor', `# up to here\n${old}\n`);
  commit('Add a floor');
  clean(check());
  const later = commit('Thanks to quuxcorp');
  const r = check();
  found(r, new RegExp(`commit ${later.slice(0, 12)}: message`));
  assert.doesNotMatch(r.out, new RegExp(`commit ${old.slice(0, 12)}`));
});

test('private names: a floor that is not in the history stops the check', notWindows, () => {
  const { git, write, commit, check } = repo();
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  git('switch', '-q', '-c', 'side');
  const side = commit('On another branch');
  git('switch', '-q', branch);
  for (const floor of [side, '1234567890123456789012345678901234567890']) {
    write('scripts/private-names-floor', floor + '\n');
    const r = check();
    assert.strictEqual(r.code, 2, r.out);
    assert.match(r.out, /isn't in this branch's history/);
    assert.doesNotMatch(r.out, /no private names found/);
  }
});

test('private names: no names, or a pattern that is not valid, stops the check', notWindows, () => {
  const { check } = repo();
  assert.strictEqual(check({ PRIVATE_NAMES: ' \n ' }).code, 2);
  const r = check({ PRIVATE_NAMES: 'zorblat(' });
  assert.strictEqual(r.code, 2);
  assert.doesNotMatch(r.out, /zorblat/);
});
