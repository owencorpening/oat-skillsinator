// Builds and runs the skills CLI and git commands. Every value that goes on
// a command line is checked first, and commands run without a shell (except
// npx on Windows, which needs one; the checks keep that safe).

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

// Run a command; resolves { code, output }. onData gets output as it comes.
function run(cmd, args, { cwd, onData, token, timeoutMs = 300000 } = {}) {
  return new Promise((resolve, reject) => {
    const win = process.platform === 'win32';
    const child = spawn(win && cmd === 'npx' ? 'npx.cmd' : cmd, args, {
      cwd,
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
    const take = isOut => chunk => {
      const text = chunk.toString().replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
      output += text;
      if (isOut) stdout += text;
      if (onData) onData(text);
    };
    child.stdout.on('data', take(true));
    child.stderr.on('data', take(false));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    const sub = token && token.onCancellationRequested(() => child.kill());
    child.on('error', err => {
      clearTimeout(timer);
      if (sub) sub.dispose();
      reject(err);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (sub) sub.dispose();
      resolve({ code, output, stdout });
    });
  });
}

module.exports = { SKILLS_CLI, addArgs, removeArgs, listArgs, cloneArgs, lastChangeArgs, display, run };
