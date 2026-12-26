// Lists the MCP servers set up on this computer, from the settings files of
// Claude Code, VS Code and Cursor. Which files, and the docs that name them:
// docs/mcp-servers.md; keep the two together.
//
// These files hold passwords and keys, so nothing from them leaves this file
// except what describe() picks out: the server's name, its program's name or
// web host, and the names of environment variables. Arguments, headers, values,
// the rest of an address, and the parser's own error messages (they quote the
// file) never do. It only reads: no server is started or contacted.

const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_SERVERS = 200; // from one file
const MAX_VARS = 30;

const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);

// Whether two Windows paths are one folder. Claude Code writes C:/app, and
// VS Code gives c:\app for it.
function sameWindowsPath(a, b) {
  const plain = p => p.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
  return /^[a-z]:[\\/]/i.test(a) && plain(a) === plain(b);
}

// The settings files that may be there. codeUserDir is the running editor's own
// User folder, and editor its name. find() gets the servers out of the file.
function settingsFiles({ home = os.homedir(), env = process.env, roots = [], codeUserDir, editor = 'VS Code' } = {}) {
  const claude = path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json');
  const copilot = path.join(env.COPILOT_HOME || path.join(home, '.copilot'), 'mcp-config.json');
  const list = [
    { app: 'Claude Code', file: claude, scope: 'user', find: d => d.mcpServers },
    // "Local" servers: for one project, but kept in the user's own file.
    ...roots.map(root => ({
      app: 'Claude Code', file: claude, scope: 'project', root, personal: true,
      find: d => {
        const projects = isMap(d.projects) ? d.projects : {};
        const key = Object.hasOwn(projects, root) ? root : Object.keys(projects).find(k => sameWindowsPath(k, root));
        return key !== undefined && isMap(projects[key]) ? projects[key].mcpServers : undefined;
      }
    })),
    ...(codeUserDir ? [{ app: editor, file: path.join(codeUserDir, 'mcp.json'), scope: 'user', find: d => d.servers }] : []),
    { app: 'VS Code (Copilot)', file: copilot, scope: 'user', find: d => d.mcpServers },
    { app: 'Cursor', file: path.join(home, '.cursor', 'mcp.json'), scope: 'user', find: d => d.mcpServers }
  ];
  for (const root of roots) {
    list.push(
      { app: 'Claude Code, VS Code (Copilot)', file: path.join(root, '.mcp.json'), scope: 'project', root, find: d => d.mcpServers },
      { app: 'VS Code', file: path.join(root, '.vscode', 'mcp.json'), scope: 'project', root, find: d => d.servers },
      { app: 'Cursor', file: path.join(root, '.cursor', 'mcp.json'), scope: 'project', root, find: d => d.mcpServers }
    );
  }
  return list;
}

// JSON as these apps accept it: with comments and commas before a closing
// bracket. One pass, so a hostile file can't make it slow.
function parseSettings(text) {
  const source = text.replace(/^\ufeff/, '');
  try {
    return JSON.parse(source);
  } catch {
    // Try again without the extras.
  }
  const out = [];
  let comma = -1; // where in `out` a comma waits to see what follows it
  for (let i = 0; i < source.length;) {
    const c = source[i];
    if (c === '"') {
      let end = i + 1;
      while (end < source.length && source[end] !== '"') end += source[end] === '\\' ? 2 : 1;
      out.push(source.slice(i, end + 1));
      comma = -1;
      i = end + 1;
    } else if (c === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i);
      i = end < 0 ? source.length : end;
    } else if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end < 0 ? source.length : end + 2;
    } else {
      if ((c === '}' || c === ']') && comma >= 0) out[comma] = '';
      if (c === ',') comma = out.length;
      else if (!/\s/.test(c)) comma = -1;
      out.push(c);
      i++;
    }
  }
  return JSON.parse(out.join(''));
}

// Text that could be a key or a password someone put where a name belongs.
function looksSecret(text) {
  return /^(sk|pk|rk|gh[a-z]|github_pat|glpat|xox[a-z]|npm|hf|key|bearer|basic)[-_ ](?=\S*\d)\S{12,}/i.test(text) ||
    /^(AKIA|ASIA|AIza|eyJ)/.test(text) ||
    text.split(/[^A-Za-z0-9]+/).some(part => part.length >= 32 || (part.length >= 16 && /\d/.test(part) && /[a-z]/i.test(part)));
}

// A server's name, on one line and not too long.
function safeName(name) {
  const text = name.replace(/[\p{C}\s]+/gu, ' ').trim();
  if (!text) return '(no name)';
  if (/:\/\/|=|@.*\./.test(text) || looksSecret(text)) return '(name not shown: it may hold a secret)';
  return [...text].length > 60 ? [...text].slice(0, 60).join('') + '…' : text;
}

// "npx" from "/usr/bin/npx". Null when it isn't plainly one program's name.
function safeProgram(command) {
  const base = command.trim().split(/[\\/]/).pop();
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/.test(base) || looksSecret(base)) return null;
  // "TOKEN=x/y" or "run --key a/b": a command line, not a path.
  return /[=\s]/.test(command.trim().replace(/^[A-Za-z]:\\Program Files( \(x86\))?\\/, '')) ? null : base;
}

// The host in an address and nothing else of it. local: it's this computer.
function safeAddress(url) {
  if (/^(unix|pipe):/i.test(url)) return { host: null, local: true };
  let u;
  try {
    u = new URL(url);
  } catch {
    return { host: null, local: false };
  }
  // An "@" further on can mean a password with a slash in it, cut short there.
  const cut = /[^/]@/.test(u.pathname + u.search + u.hash);
  if (!/^(https?|wss?):$/.test(u.protocol) || cut || /[${}%]/.test(u.host)) return { host: null, local: false };
  const local = /^(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0)$/.test(u.hostname) || u.hostname.endsWith('.localhost');
  const host = u.hostname.split('.').map(part => (looksSecret(part) ? '…' : part)).join('.');
  return { host: host + (u.port ? ':' + u.port : ''), local };
}

// The only facts about a server that are ever shown.
function describe(name, settings) {
  const s = isMap(settings) ? settings : {};
  const facts = { name: safeName(name), runs: 'unknown', target: null, vars: [], moreVars: 0 };
  const has = key => typeof s[key] === 'string' && s[key].trim() !== '';
  if (has('command') && !(has('url') && /http|sse|ws/i.test(String(s.type)))) {
    facts.runs = 'here';
    facts.target = safeProgram(s.command);
  } else if (has('url')) {
    const { host, local } = safeAddress(s.url.trim());
    facts.runs = local ? 'local-address' : 'web';
    facts.target = host;
  }
  if (isMap(s.env)) {
    const names = Object.keys(s.env);
    facts.vars = names.filter(n => /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(n) && !looksSecret(n)).slice(0, MAX_VARS);
    facts.moreVars = names.length - facts.vars.length;
  }
  return facts;
}

// Reads one file. Returns { data } or { problem }, where problem is null for a
// file that isn't there and otherwise a fixed text.
function readSettings(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return { problem: "isn't a file" };
    if (st.size > MAX_BYTES) return { problem: 'is over 10 MB, so it was skipped' };
    const text = fs.readFileSync(file, 'utf8');
    if (!text.trim()) return { data: {} };
    let data;
    try {
      data = parseSettings(text);
    } catch {
      return { problem: "isn't valid JSON" };
    }
    return isMap(data) ? { data } : { problem: "isn't in the expected form" };
  } catch (e) {
    return { problem: e.code === 'ENOENT' || e.code === 'ENOTDIR' ? null : "can't be read" };
  }
}

// { servers, notes, missing }. servers: describe()'s facts plus app, file,
// scope, root and personal. notes: [{ file, text }] for files with a problem.
// missing: how many of the files aren't there, which is normal.
function listServers(options) {
  const servers = [];
  const notes = [];
  const read = new Map();
  let missing = 0;
  for (const { app, file, scope, root, personal, find } of settingsFiles(options)) {
    if (!read.has(file)) {
      const result = readSettings(file);
      read.set(file, result);
      if (result.problem) notes.push({ file, text: result.problem });
      else if (!result.data) missing++;
    }
    const { data } = read.get(file);
    if (!data) continue;
    const found = find(data);
    if (found === undefined || found === null) continue;
    if (!isMap(found)) {
      notes.push({ file, text: "has a server list that isn't in the expected form" });
      continue;
    }
    const entries = Object.entries(found);
    if (entries.length > MAX_SERVERS) notes.push({ file, text: `has ${entries.length} servers; the first ${MAX_SERVERS} are listed` });
    entries.slice(0, MAX_SERVERS).forEach(([name, settings], index) => {
      servers.push({ ...describe(name, settings), app, file, scope, root, personal: !!personal, index });
    });
  }
  servers.sort((a, b) => a.name.localeCompare(b.name) || a.app.localeCompare(b.app));
  return { servers, notes, missing };
}

// Where it runs, in words.
function runsText(server) {
  const { runs, target } = server;
  if (runs === 'here') return 'Runs on this computer' + (target ? ': ' + target : '');
  if (runs === 'web') return 'At a web address' + (target ? ': ' + target : ' (not shown)');
  if (runs === 'local-address') return 'At an address on this computer' + (target ? ': ' + target : '');
  return "The file doesn't say where it runs";
}

const tilde = (file, home = os.homedir()) => (file.startsWith(home + path.sep) ? '~' + file.slice(home.length) : file);

module.exports = { MAX_BYTES, listServers, parseSettings, runsText, settingsFiles, tilde };
