// Finds the skills installed on this machine. Claude Code's folders are read
// directly (the user-level ~/.claude/skills and the project's .claude/skills),
// which is instant and needs nothing else. Other agents' skills come from the
// skills CLI's own listing (mergeAgentListing), which knows where each of its
// agents keeps them. Read-only: it never changes anything.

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

// The day the skills CLI last installed or updated a skill for all projects, as
// it recorded it, or ''. It keeps no date for a project's skills.
function installedOn(skill, home = os.homedir()) {
  if (skill.scope !== 'user') return '';
  try {
    const { skills } = JSON.parse(fs.readFileSync(path.join(home, '.agents', '.skill-lock.json'), 'utf8'));
    const own = name => (Object.hasOwn(skills, name) ? skills[name] : undefined);
    const entry = own(skill.name) || own(path.basename(skill.folder));
    const date = new Date(entry.updatedAt || entry.installedAt);
    return entry.source === skill.source ? date.toISOString().slice(0, 10) : '';
  } catch {
    return '';
  }
}

// Claude Code keeps its settings in CLAUDE_CONFIG_DIR when that is set.
function userSkillsDir(home = os.homedir(), env = process.env) {
  return env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, 'skills') : path.join(home, '.claude', 'skills');
}

function projectSkillsDir(root) {
  return root ? path.join(root, '.claude', 'skills') : undefined;
}

// projectRoots: every folder open in the window. A project's skill carries the
// folder it belongs to as `root`.
function listSkills({ home = os.homedir(), projectRoots = [], env = process.env } = {}) {
  const roots = [
    { scope: 'user', dir: userSkillsDir(home, env), sources: readSources(path.join(home, '.agents', '.skill-lock.json')) }
  ];
  for (const projectRoot of projectRoots) {
    roots.push({ scope: 'project', root: projectRoot, dir: projectSkillsDir(projectRoot), sources: readSources(path.join(projectRoot, 'skills-lock.json')) });
  }
  const skills = [];
  for (const { scope, root, dir, sources } of roots) {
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
        root,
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

// The skills CLI's `ls --json` output: keep only well-formed entries.
function parseListing(text) {
  let data;
  try {
    data = JSON.parse(String(text || '').trim());
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const out = [];
  for (const e of data) {
    if (!e || typeof e.name !== 'string' || typeof e.path !== 'string' || !path.isAbsolute(e.path)) continue;
    out.push({
      name: e.name.slice(0, 200),
      path: e.path,
      source: typeof e.source === 'string' && /^[\w.-]+\/[\w.-]+$/.test(e.source) ? e.source : '',
      agents: (Array.isArray(e.agents) ? e.agents : []).filter(a => typeof a === 'string').map(a => a.slice(0, 60)).slice(0, 100)
    });
  }
  return out;
}

// The native one: on Windows and macOS it also gives the letters' true case, so
// VS Code's c:\app and the CLI's C:\app are one folder.
function real(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
}

// Adds the CLI's listing for one scope (and, for a project, one folder) to the Claude Code skills: which agents
// read each skill, and the skills only other agents have. Returns a new list.
function mergeAgentListing(skills, entries, scope, root) {
  const out = skills.map(s => Object.assign({}, s));
  const byPath = new Map(out.filter(s => s.scope === scope && s.root === root).map(s => [real(s.folder), s]));
  for (const e of entries || []) {
    const known = byPath.get(real(e.path));
    if (known) {
      known.agents = e.agents;
      if (!known.source && e.source) known.source = e.source;
      continue;
    }
    const file = path.join(e.path, 'SKILL.md');
    let fm = {};
    try {
      fm = parseFrontmatter(fs.readFileSync(file, 'utf8'));
    } catch {
      continue; // gone, or not a skill folder after all
    }
    const s = {
      scope,
      root,
      name: fm.name || e.name,
      description: fm.description || '',
      manualOnly: !!fm.manualOnly,
      folder: e.path,
      file,
      source: e.source,
      synced: false,
      agents: e.agents,
      // Not in Claude Code's folders: only other agents read it.
      otherAgents: true
    };
    out.push(s);
    byPath.set(real(e.path), s);
  }
  out.sort((a, b) => a.scope.localeCompare(b.scope) || a.name.localeCompare(b.name));
  return out;
}

// The agents that read a skill, when known. Skills in Claude Code's folders
// are read by Claude Code at least.
function agentsOf(skill) {
  if (Array.isArray(skill.agents) && skill.agents.length) return skill.agents;
  return skill.otherAgents ? [] : ['Claude Code'];
}

module.exports = {
  parseFrontmatter, findSkillFolders, readSources, installedOn, listSkills, userSkillsDir, projectSkillsDir,
  parseListing, mergeAgentListing, agentsOf
};
