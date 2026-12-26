// Reviews a skill folder before it is installed: lists its files and flags
// anything that runs code, downloads programs, hooks into the agent or may try
// to steer it against the user.
// Read-only. Nothing in the folder is ever run.

const fs = require('fs');
const path = require('path');
const { parseFrontmatter } = require('./inventory');
const { scanText, visible, MAX_FINDINGS } = require('./steering');

const CODE_EXTENSIONS = new Set([
  '.sh', '.bash', '.zsh', '.py', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts',
  '.cmd', '.bat', '.ps1', '.rb', '.pl', '.php', '.exe', '.dll', '.so', '.dylib', '.jar'
]);
const DOWNLOAD_RE = /\bcurl\s|\bwget\s|\bnpx\s|\bnpm\s+(i|install)\b|\bpip3?\s+install\b|\buv\s+(tool\s+)?install\b|releases\/download|Invoke-WebRequest|\biwr\s/;
const HOOK_RE = /"hooks"\s*:|^hooks:|PreToolUse|PostToolUse|SessionStart|UserPromptSubmit/m;

const COMMENTS_IN = new Set(['.md', '.mdx', '.markdown', '.html', '.htm', '.txt']);

const MAX_FILES = 2000;
const MAX_SCAN_BYTES = 1024 * 1024;

// Reads one thing for the review. What can't be read stops the review: passing
// over it would make a skill look checked when it wasn't.
function must(read, rel) {
  try {
    return read();
  } catch (e) {
    throw new Error("Couldn't read " + visible(rel) + ' in this skill (' + (e.code || e.message) + "), so it can't be reviewed.");
  }
}

function walk(dir, base = dir, out = []) {
  const entries = must(() => fs.readdirSync(dir, { withFileTypes: true }), path.relative(base, dir) || 'the folder');
  for (const e of entries) {
    if (out.length >= MAX_FILES) break;
    if (e.name === '.git') continue;
    const full = path.join(dir, e.name);
    // Symlinks are listed but never followed: they could point anywhere.
    if (e.isSymbolicLink()) out.push({ full, rel: path.relative(base, full), symlink: true });
    else if (e.isDirectory()) walk(full, base, out);
    else if (e.isFile()) out.push({ full, rel: path.relative(base, full) });
  }
  return out;
}

function isBinary(buf) {
  return buf.subarray(0, 8000).includes(0);
}

// A script or a program without an ending (#!, or a Linux or Windows program).
// Windows keeps no "can be run" mark, so there the first bytes have to say it.
function startsLikeCode(buf) {
  const start = buf.subarray(0, 4).toString('latin1');
  return start.startsWith('#!') || start === '\x7fELF' || (start.startsWith('MZ') && isBinary(buf));
}

// Whether a file too big to scan is text, from its first bytes.
function looksLikeText(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(8000);
    return !isBinary(buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0)));
  } finally {
    fs.closeSync(fd);
  }
}

// One entry for a line, with every reason it was flagged.
function addSteering(steering, rel, found) {
  for (const f of found) {
    const last = steering[steering.length - 1];
    if (last && last.path === rel && last.line === f.line) last.reasons.push(f.reason);
    else if (steering.length < MAX_FINDINGS) {
      steering.push({ path: rel, file: visible(rel), line: f.line, text: f.text, reasons: [f.reason], quoted: f.quoted });
    } else return true;
  }
  return false;
}

function reviewFolder(dir) {
  const skillFile = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(skillFile)) throw new Error('No SKILL.md in ' + dir);
  const frontmatter = parseFrontmatter(must(() => fs.readFileSync(skillFile, 'utf8'), 'SKILL.md'));
  const entries = walk(dir);
  const files = [];
  const codeFiles = [];
  const downloads = [];
  const hooks = [];
  const symlinks = [];
  const steering = [];
  const unread = [];
  let moreSteering = false;
  let totalBytes = 0;

  for (const entry of entries) {
    const rel = entry.rel.split(path.sep).join('/');
    if (entry.symlink) {
      symlinks.push(rel);
      files.push({ path: rel, size: 0 });
      continue;
    }
    const st = must(() => fs.statSync(entry.full), rel);
    totalBytes += st.size;
    files.push({ path: rel, size: st.size });
    const executable = (st.mode & 0o111) !== 0;
    const isCode = CODE_EXTENSIONS.has(path.extname(rel).toLowerCase()) || executable;
    if (isCode) codeFiles.push(rel);
    if (st.size > MAX_SCAN_BYTES) {
      if (must(() => looksLikeText(entry.full), rel)) unread.push(visible(rel));
      continue;
    }
    const buf = must(() => fs.readFileSync(entry.full), rel);
    if (!isCode && startsLikeCode(buf)) codeFiles.push(rel);
    if (isBinary(buf)) continue;
    const text = buf.toString('utf8');
    if (HOOK_RE.test(text)) hooks.push(rel);
    if (addSteering(steering, rel, scanText(text, {
      comments: COMMENTS_IN.has(path.extname(rel).toLowerCase()),
      max: 2 * MAX_FINDINGS // enough to know whether there are more than are kept
    }))) moreSteering = true;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length && downloads.length < 20; i++) {
      if (DOWNLOAD_RE.test(lines[i])) downloads.push({ file: rel, line: i + 1, text: lines[i].trim().slice(0, 200) });
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  codeFiles.sort();
  return {
    name: frontmatter.name || path.basename(dir),
    description: frontmatter.description || '',
    manualOnly: !!frontmatter.manualOnly,
    files,
    totalBytes,
    truncated: entries.length >= MAX_FILES,
    codeFiles,
    downloads,
    hooks,
    symlinks,
    steering,       // [{ path, file, line, text, reasons, quoted }], safe to show except path
    moreSteering,   // there were more than MAX_FINDINGS
    unread          // text files too big to check
  };
}

// Find the folder of the skill called `name` in a downloaded repo. Where a
// repo has copies for several tools, prefer .claude/skills, then skills/,
// then plugin/skills/, then the shallowest match anywhere. A repo can hold
// links: one that leads out of it, into the user's own files, doesn't count.
function findSkillFolder(repoDir, name) {
  const root = fs.realpathSync(repoDir) + path.sep;
  const inside = file => {
    try {
      return fs.realpathSync(file).startsWith(root);
    } catch {
      return false; // not there
    }
  };
  for (const rel of ['.claude/skills', 'skills', 'plugin/skills']) {
    const folder = path.join(repoDir, rel, name);
    if (inside(path.join(folder, 'SKILL.md'))) return folder;
  }
  const matches = [];
  (function search(dir, depth) {
    if (depth > 6) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === '.git' || e.name === 'node_modules' || !e.isDirectory()) continue;
      const full = path.join(dir, e.name);
      const file = path.join(full, 'SKILL.md');
      if (inside(file)) {
        try {
          const fm = parseFrontmatter(fs.readFileSync(file, 'utf8'));
          if (fm.name === name || (!fm.name && e.name === name)) matches.push(full);
        } catch {
          // skip unreadable
        }
      }
      search(full, depth + 1);
    }
  })(repoDir, 0);
  // A SKILL.md at the root of the repo counts too.
  const rootFile = path.join(repoDir, 'SKILL.md');
  if (inside(rootFile)) {
    const fm = parseFrontmatter(must(() => fs.readFileSync(rootFile, 'utf8'), 'SKILL.md'));
    if (fm.name === name) matches.push(repoDir);
  }
  matches.sort((a, b) => a.split(path.sep).length - b.split(path.sep).length);
  return matches[0];
}

function formatBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
  return (Math.round(n / 1024 / 102.4) / 10) + ' MB';
}

module.exports = { reviewFolder, findSkillFolder, formatBytes, CODE_EXTENSIONS, DOWNLOAD_RE, HOOK_RE };
