// Builds and runs the skills CLI and git commands. Every value that goes on
// a command line is checked first, and commands run without a shell (except
// npx on Windows, which needs one; the checks keep that safe).

const fs = require('fs');
const { spawn } = require('child_process');
const { REPO_RE, SKILL_RE } = require('./search');
const { isAgent, DEFAULT_AGENTS } = require('./agents');

// Pinned, so an install always runs the version this extension was tested with.
const SKILLS_CLI = 'skills@1.11.0';

function check(source, skill) {
  if (source !== undefined && !REPO_RE.test(source)) throw new Error('Not a GitHub owner/repo: ' + source);
  if (!SKILL_RE.test(skill)) throw new Error('Not a skill name: ' + skill);
}

function addArgs({ source, skill, scope, agents = DEFAULT_AGENTS }) {
  check(source, skill);
  if (!Array.isArray(agents) || !agents.length) throw new Error('No agent to install for.');
  for (const a of agents) if (!isAgent(a)) throw new Error('Not a known agent: ' + a);
  const args = ['-y', SKILLS_CLI, 'add', source, '--skill', skill];
  for (const a of agents) args.push('--agent', a);
  args.push('-y');
  if (scope === 'user') args.push('-g');
  return args;
}

// Without an agent, the CLI removes the skill for every agent that has it.
function removeArgs({ skill, scope, everyAgent = false }) {
  check(undefined, skill);
  const args = ['-y', SKILLS_CLI, 'remove', skill];
  if (!everyAgent) args.push('--agent', 'claude-code');
  args.push('-y');
  if (scope === 'user') args.push('-g');
  return args;
}

// Every agent's installed skills, as JSON: the project's, or with -g, the
// user's.
function listArgs({ scope }) {
  const args = ['-y', SKILLS_CLI, 'ls', '--json'];
  if (scope === 'user') args.push('-g');
  return args;
}

// Shallow clone for review. Hooks off, no prompts, no LFS downloads: nothing
// from the repo runs.
function cloneArgs(source, dest) {
  check(source, 'x');
  return [
    '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
    '-c', 'protocol.file.allow=never',
    'clone', '--depth', '1', '--single-branch', '--no-tags', '--quiet',
    'https://github.com/' + source + '.git', dest
  ];
}

// When the newest commit in a downloaded repository was made. Reads the clone;
// asks no server.
function lastChangeArgs(dir) {
  return ['-c', 'log.showSignature=false', '-C', dir, 'log', '-1', '--format=%cI'];
}

function display(cmd, args) {
  return [cmd, ...args].join(' ');
}

// Text from a command, safe to show: no passwords or keys. A web address loses
// its user name, password and query, where tokens go.
const KEY_RE = /\b(gh[a-z]_|github_pat_|glpat-|npm_(?=[A-Za-z0-9]{30})|sk-|xox[a-z]-)[\w-]{8,}/g;
function redact(text) {
  return String(text == null ? '' : text)
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)([^\s'"<>]*)/gi, (_, scheme, rest) => {
      const [, host, after] = /^([^/?#]*)(.*)$/s.exec(rest);
      return scheme + host.slice(host.lastIndexOf('@') + 1) + after.replace(/[?#].*$/s, '?…');
    })
    .replace(/((?:proxy-)?authorization\s*[:=]\s*)(?:(?:basic|bearer|token)\s+)?\S+/gi, '$1…')
    .replace(/(_(?:authToken|password|auth)\s*[:=]\s*)\S+/gi, '$1…')
    .replace(KEY_RE, '$1…');
}

// Ends a command and whatever it started: npx runs the skills CLI as a child
// of its own, which would otherwise carry on and keep us waiting.
function stop(child) {
  if (process.platform === 'win32') return child.kill();
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill();
  }
}

// Run a command; resolves { code, output, stdout, timedOut, cancelled }.
// onData gets the output line by line, already redacted; `output` and `stdout`
// are not, so redact what is shown of them.
function run(cmd, args, { cwd, onData, token, timeoutMs = 300000 } = {}) {
  return new Promise((resolve, reject) => {
    const win = process.platform === 'win32';
    // Node would call this ENOENT too, as if the command were missing.
    if (cwd && !fs.existsSync(cwd)) return reject(new Error("the folder isn't there: " + cwd));
    const child = spawn(win && cmd === 'npx' ? 'npx.cmd' : cmd, args, {
      cwd,
      detached: !win, // its own process group, for stop()
      shell: win && cmd === 'npx',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        NO_COLOR: '1',
        FORCE_COLOR: '0',
        GIT_TERMINAL_PROMPT: '0',
        GIT_LFS_SKIP_SMUDGE: '1',
        // The skills CLI asks to send usage counts; don't.
        DISABLE_TELEMETRY: '1',
        DO_NOT_TRACK: '1'
      }
    });
    let output = '';
    let stdout = '';
    let timedOut = false;
    let cancelled = false;
    // Whole lines only, so a color code or a key that comes in two pieces is
    // still seen as one. flush() takes what is left at the end.
    const take = (stream, isOut) => {
      let rest = '';
      const pass = text => {
        const plain = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
        output += plain;
        if (isOut) stdout += plain;
        if (plain && onData) onData(redact(plain));
      };
      stream.setEncoding('utf8');
      stream.on('data', chunk => {
        const lines = (rest + chunk).split(/(?<=\n)/);
        rest = lines.at(-1).endsWith('\n') ? '' : lines.pop();
        pass(lines.join(''));
      });
      return () => pass(rest);
    };
    const flush = [take(child.stdout, true), take(child.stderr, false)];
    const timer = setTimeout(() => { timedOut = true; stop(child); }, timeoutMs);
    const sub = token && token.onCancellationRequested(() => { cancelled = true; stop(child); });
    child.on('error', err => {
      clearTimeout(timer);
      if (sub) sub.dispose();
      reject(err);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (sub) sub.dispose();
      flush.forEach(f => f());
      resolve({ code, output, stdout, timedOut, cancelled });
    });
  });
}

module.exports = { SKILLS_CLI, addArgs, removeArgs, listArgs, cloneArgs, lastChangeArgs, display, redact, run };
