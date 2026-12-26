// Stands in for npx and git, the only programs on the test window's PATH. It writes down each call and does what the
// real one would, with made-up files. A call it doesn't know fails, and fails the test.
const fs = require('fs');
const os = require('os');
const path = require('path');

const [, , program, ...args] = process.argv;
const dir = process.env.SKILLSINATOR_TEST;
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const by = read(`/proc/${process.ppid}/cmdline`).replace(/\0/g, ' ').slice(0, 300);
const line = JSON.stringify({ program, args, cwd: process.cwd(), by }) + '\n';

// VS Code's Copilot part runs git too, in a process of its own, to look at the folder the extension is run from.
// Skillsinator runs in the extension host, so that isn't its call. It hears that there is no repository.
if (program === 'git' && String(process.ppid) !== read(path.join(dir, 'host'))) {
  fs.appendFileSync(path.join(dir, 'others.log'), line);
  console.error('fatal: not a git repository');
  process.exit(128);
}
fs.appendFileSync(path.join(dir, 'calls.log'), line);

const skillMd = name => `---\nname: ${name}\ndescription: The ${name} skill, made up for this test. Use when testing.\n---\n\nDo the thing.\n`;
const at = root => path.join(root, '.claude', 'skills');
const known = {
  npx() {
    if (args[0] !== '-y' || !/^skills@[\d.]+$/.test(args[1])) return false;
    const root = args.includes('-g') ? os.homedir() : process.cwd();
    const lock = path.join(root, args.includes('-g') ? '.agents/.skill-lock.json' : 'skills-lock.json');
    const change = fn => {
      const data = fs.existsSync(lock) ? JSON.parse(fs.readFileSync(lock, 'utf8')) : { version: 3, skills: {} };
      fn(data.skills);
      fs.mkdirSync(path.dirname(lock), { recursive: true });
      fs.writeFileSync(lock, JSON.stringify(data));
    };
    if (args[2] === 'ls') {
      const file = path.join(dir, 'listing.json');
      console.log(args.includes('-g') && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '[]');
      return true;
    }
    const name = args[2] === 'add' ? args[args.indexOf('--skill') + 1] : args[3];
    if (args[2] === 'add') {
      fs.mkdirSync(path.join(at(root), name), { recursive: true });
      fs.writeFileSync(path.join(at(root), name, 'SKILL.md'), skillMd(name));
      change(skills => { skills[name] = { source: args[3], installedAt: '2026-11-02T10:00:00Z' }; });
      return true;
    }
    if (args[2] === 'remove') {
      fs.rmSync(path.join(at(root), name), { recursive: true });
      change(skills => { delete skills[name]; });
      return true;
    }
    return false;
  },
  git() {
    if (args.includes('clone')) {
      const to = path.join(args.at(-1), 'skills', 'made-up-forms');
      fs.mkdirSync(to, { recursive: true });
      fs.writeFileSync(path.join(to, 'SKILL.md'), skillMd('made-up-forms'));
      return true;
    }
    if (args.includes('log')) {
      console.log('2026-11-01T10:00:00+00:00');
      return true;
    }
    return false;
  }
};

if (!known[program] || !known[program]()) {
  fs.appendFileSync(path.join(dir, 'forbidden.log'), line);
  console.error('The stand-in does not know this call.');
  process.exit(1);
}
