// Reviews a skill folder before it is installed: lists its files and flags
// anything that runs code, downloads programs or hooks into the agent.
// Read-only. Nothing in the folder is ever run.

const fs = require('fs');
const path = require('path');
const { parseFrontmatter } = require('./inventory');

const CODE_EXTENSIONS = new Set([
  '.sh', '.bash', '.zsh', '.py', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts',
  '.cmd', '.bat', '.ps1', '.rb', '.pl', '.php', '.exe', '.dll', '.so', '.dylib', '.jar'
]);
const DOWNLOAD_RE = /\bcurl\s|\bwget\s|\bnpx\s|\bnpm\s+(i|install)\b|\bpip3?\s+install\b|\buv\s+(tool\s+)?install\b|releases\/download|Invoke-WebRequest|\biwr\s/;
const HOOK_RE = /"hooks"\s*:|^hooks:|PreToolUse|PostToolUse|SessionStart|UserPromptSubmit/m;

const MAX_FILES = 2000;
const MAX_SCAN_BYTES = 1024 * 1024;

function walk(dir, base = dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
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

function reviewFolder(dir) {
  const skillFile = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(skillFile)) throw new Error('No SKILL.md in ' + dir);
  const frontmatter = parseFrontmatter(fs.readFileSync(skillFile, 'utf8'));
  const entries = walk(dir);
  const files = [];
  const codeFiles = [];
  const downloads = [];
  const hooks = [];
  const symlinks = [];
  let totalBytes = 0;

  for (const entry of entries) {
    const rel = entry.rel.split(path.sep).join('/');
    if (entry.symlink) {
      symlinks.push(rel);
      files.push({ path: rel, size: 0 });
      continue;
    }
    let st;
    try {
      st = fs.statSync(entry.full);
    } catch {
      continue;
    }
    totalBytes += st.size;
    files.push({ path: rel, size: st.size });
    const executable = (st.mode & 0o111) !== 0;
    if (CODE_EXTENSIONS.has(path.extname(rel).toLowerCase()) || executable) codeFiles.push(rel);
    if (st.size > MAX_SCAN_BYTES) continue;
    const buf = fs.readFileSync(entry.full);
    if (isBinary(buf)) continue;
    const text = buf.toString('utf8');
    if (HOOK_RE.test(text)) hooks.push(rel);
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
    symlinks
  };
}

// Find the folder of the skill called `name` in a downloaded repo. Where a
// repo has copies for several tools, prefer .claude/skills, then skills/,
// then plugin/skills/, then the shallowest match anywhere.
function findSkillFolder(repoDir, name) {
  for (const rel of ['.claude/skills', 'skills', 'plugin/skills']) {
    const folder = path.join(repoDir, rel, name);
    if (fs.existsSync(path.join(folder, 'SKILL.md'))) return folder;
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
      if (fs.existsSync(file)) {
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
  if (fs.existsSync(rootFile)) {
    const fm = parseFrontmatter(fs.readFileSync(rootFile, 'utf8'));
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
