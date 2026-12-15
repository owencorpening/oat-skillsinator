// Finds the Claude Code skills installed on this machine: the user-level
// folder (~/.claude/skills, every project) and the open project's
// .claude/skills folder. Read-only: it never changes anything.

const fs = require('fs');
const path = require('path');
const os = require('os');

// Read name, description and disable-model-invocation from a SKILL.md's
// frontmatter. Handles plain, quoted and folded (> or |) values.
function parseFrontmatter(text) {
  const out = {};
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return out;
  const lines = match[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let value = kv[2].trim();
    if (value === '>' || value === '|' || value === '>-' || value === '|-') {
      const parts = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      value = parts.join(value.startsWith('|') ? '\n' : ' ');
    } else {
      value = value.replace(/^(["'])([\s\S]*)\1$/, '$2');
    }
    out[kv[1]] = value;
  }
  return {
    name: out.name,
    description: out.description,
    // Skills marked this way only run when the user types /name.
    manualOnly: /^(true|yes)$/i.test(out['disable-model-invocation'] || '')
  };
}

// Folders holding a SKILL.md, up to two levels down (covers grouped folders
// such as synced/).
function findSkillFolders(dir, depth = 0, found = []) {
  if (depth > 2) return found;
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return found;
  }
  for (const entry of entries) {
    // Hidden folders, such as .trash, hold deleted or internal copies.
    if (entry.startsWith('.')) continue;
    const full = path.join(dir, entry);
    let st;
    try {
      st = fs.statSync(full);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    const file = path.join(full, 'SKILL.md');
    if (fs.existsSync(file)) found.push({ folder: full, file });
    else findSkillFolders(full, depth + 1, found);
  }
  return found;
}

// Where each skill came from, from the skills CLI's lock files. Skills put in
// place another way have no entry.
function readSources(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const out = {};
    for (const [name, entry] of Object.entries(data.skills || {})) {
      if (entry && typeof entry.source === 'string') out[name] = entry.source;
    }
    return out;
  } catch {
    return {};
  }
}

// Claude Code keeps its settings in CLAUDE_CONFIG_DIR when that is set.
function userSkillsDir(home = os.homedir(), env = process.env) {
  return env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, 'skills') : path.join(home, '.claude', 'skills');
}

function projectSkillsDir(root) {
  return root ? path.join(root, '.claude', 'skills') : undefined;
}

function listSkills({ home = os.homedir(), projectRoot, env = process.env } = {}) {
  const roots = [
    { scope: 'user', dir: userSkillsDir(home, env), sources: readSources(path.join(home, '.agents', '.skill-lock.json')) }
  ];
  if (projectRoot) {
    roots.push({ scope: 'project', dir: projectSkillsDir(projectRoot), sources: readSources(path.join(projectRoot, 'skills-lock.json')) });
  }
  const skills = [];
  for (const { scope, dir, sources } of roots) {
    for (const { folder, file } of findSkillFolders(dir)) {
      let fm = {};
      try {
        fm = parseFrontmatter(fs.readFileSync(file, 'utf8'));
      } catch {
        // Unreadable SKILL.md: still list the folder.
      }
      const name = fm.name || path.basename(folder);
      const rel = path.relative(dir, folder);
      skills.push({
        scope,
        name,
        description: fm.description || '',
        manualOnly: !!fm.manualOnly,
        folder,
        file,
        source: sources[name] || sources[path.basename(folder)] || '',
        // Synced from the user's Claude account; the sync would put it back.
        synced: rel.split(path.sep)[0] === 'synced'
      });
    }
  }
  skills.sort((a, b) => a.scope.localeCompare(b.scope) || a.name.localeCompare(b.name));
  return skills;
}

module.exports = { parseFrontmatter, findSkillFolders, readSources, listSkills, userSkillsDir, projectSkillsDir };
