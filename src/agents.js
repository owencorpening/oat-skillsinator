const path = require('path');

// The coding agents the pinned skills CLI can install for (its --agent
// values), copied from that version. Common ones first, then A to Z.
// Update this list when SKILLS_CLI in cli.js changes.

const COMMON = [
  ['claude-code', 'Claude Code'],
  ['github-copilot', 'GitHub Copilot'],
  ['cursor', 'Cursor'],
  ['codex', 'Codex'],
  ['gemini-cli', 'Gemini CLI'],
  ['windsurf', 'Windsurf'],
  ['cline', 'Cline'],
  ['roo', 'Roo Code'],
  ['opencode', 'OpenCode'],
  ['universal', 'Universal']
];

const OTHERS = [
  ['adal', 'AdaL'],
  ['aider-desk', 'AiderDesk'],
  ['amp', 'Amp'],
  ['antigravity', 'Antigravity'],
  ['antigravity-cli', 'Antigravity CLI'],
  ['astrbot', 'AstrBot'],
  ['augment', 'Augment'],
  ['autohand-code', 'Autohand Code CLI'],
  ['codestudio', 'Code Studio'],
  ['codearts-agent', 'CodeArts Agent'],
  ['codebuddy', 'CodeBuddy'],
  ['codemaker', 'Codemaker'],
  ['command-code', 'Command Code'],
  ['continue', 'Continue'],
  ['cortex', 'Cortex Code'],
  ['crush', 'Crush'],
  ['deepagents', 'Deep Agents'],
  ['devin', 'Devin for Terminal'],
  ['dexto', 'Dexto'],
  ['droid', 'Droid'],
  ['eve', 'Eve'],
  ['firebender', 'Firebender'],
  ['forgecode', 'ForgeCode'],
  ['fx', 'fx'],
  ['goose', 'Goose'],
  ['grok', 'Grok Build'],
  ['hermes-agent', 'Hermes Agent'],
  ['bob', 'IBM Bob'],
  ['iflow-cli', 'iFlow CLI'],
  ['inference-sh', 'inference.sh'],
  ['jazz', 'Jazz'],
  ['junie', 'Junie'],
  ['kilo', 'Kilo Code'],
  ['kimchi', 'Kimchi'],
  ['kimi-code-cli', 'Kimi Code CLI'],
  ['kiro-cli', 'Kiro CLI'],
  ['kode', 'Kode'],
  ['lingma', 'Lingma'],
  ['loaf', 'Loaf'],
  ['mcpjam', 'MCPJam'],
  ['minimax-code', 'MiniMax Code'],
  ['mistral-vibe', 'Mistral Vibe'],
  ['moxby', 'Moxby'],
  ['mux', 'Mux'],
  ['neovate', 'Neovate'],
  ['ona', 'Ona'],
  ['openclaw', 'OpenClaw'],
  ['openhands', 'OpenHands'],
  ['pi', 'Pi'],
  ['pochi', 'Pochi'],
  ['posit-assistant', 'Posit Assistant'],
  ['promptscript', 'PromptScript'],
  ['qoder', 'Qoder'],
  ['qoder-cn', 'Qoder CN'],
  ['qwen-code', 'Qwen Code'],
  ['reasonix', 'Reasonix'],
  ['replit', 'Replit'],
  ['rovodev', 'Rovo Dev'],
  ['sarvam-code', 'Sarvam Code'],
  ['tabnine-cli', 'Tabnine CLI'],
  ['terramind', 'Terramind'],
  ['tinycloud', 'Tinycloud'],
  ['trae', 'Trae'],
  ['trae-cn', 'Trae CN'],
  ['warp', 'Warp'],
  ['zcode', 'ZCode'],
  ['zed', 'Zed'],
  ['zencoder', 'Zencoder'],
  ['zenflow', 'Zenflow']
];

const AGENTS = [...COMMON, ...OTHERS].map(([id, name]) => ({ id, name }));
const NAMES = new Map(AGENTS.map(a => [a.id, a.name]));
const DEFAULT_AGENTS = ['claude-code'];

// Where an agent reads the skills for all projects, only for agents whose own
// docs or source name the folder the pinned skills CLI installs to. The sources
// are in docs/agent-folders.md; keep the two together. MOVED_BY: a variable that
// moves the agent's folder without the CLI knowing. NOT_WINDOWS: the agent's
// docs don't say where the folder is there.
const SKILL_FOLDERS = {
  'claude-code': ['.claude', 'skills'],
  'github-copilot': ['.copilot', 'skills'],
  cursor: ['.cursor', 'skills'],
  codex: ['.agents', 'skills'],
  'gemini-cli': ['.gemini', 'skills'],
  cline: ['.agents', 'skills'],
  roo: ['.roo', 'skills'],
  opencode: ['.config', 'opencode', 'skills']
};
const MOVED_BY = { 'github-copilot': 'COPILOT_HOME', 'gemini-cli': 'GEMINI_CLI_HOME', opencode: 'OPENCODE_CONFIG_DIR' };
const NOT_WINDOWS = new Set(['cursor']);

// That folder, or '' when it isn't known for certain.
function skillsFolder(id, { home, env = process.env, platform = process.platform }) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  if (!Object.hasOwn(SKILL_FOLDERS, id) || env[MOVED_BY[id]] || (platform === 'win32' && NOT_WINDOWS.has(id))) return '';
  if (id === 'claude-code' && env.CLAUDE_CONFIG_DIR) return p.join(env.CLAUDE_CONFIG_DIR, 'skills');
  if (id === 'opencode' && env.XDG_CONFIG_HOME) return p.join(env.XDG_CONFIG_HOME, 'opencode', 'skills');
  return p.join(home, ...SKILL_FOLDERS[id]);
}

function isAgent(id) {
  return NAMES.has(id);
}

// The saved choice, with anything unknown dropped; Claude Code if nothing is left.
function cleanAgents(ids) {
  const out = Array.isArray(ids) ? [...new Set(ids.filter(isAgent))] : [];
  return out.length ? out : [...DEFAULT_AGENTS];
}

// "Claude Code", "Claude Code and Cursor", "Claude Code, Cursor and Codex".
// With asList, the names as an array instead.
function agentNames(ids, asList = false) {
  const n = ids.map(id => NAMES.get(id) || id);
  if (asList) return n;
  return n.length < 2 ? n.join("") : n.slice(0, -1).join(", ") + " and " + n[n.length - 1];
}

module.exports = { AGENTS, COMMON_COUNT: COMMON.length, DEFAULT_AGENTS, isAgent, cleanAgents, agentNames, skillsFolder };
