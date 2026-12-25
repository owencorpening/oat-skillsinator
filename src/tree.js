// The Installed view: skills grouped by where they apply (all projects, this
// project, or each open folder when there are several), then by where they came from.

const vscode = require('vscode');
const path = require('path');
const { formatInstalls } = require('./search');
const { agentsOf } = require('./inventory');
const { runsText, tilde } = require('./mcp');

// "Claude Code", "Claude Code, Cursor", "Claude Code +31": Claude Code first.
function agentsText(skill) {
  const a = [...agentsOf(skill)].sort((x, y) => (y === 'Claude Code') - (x === 'Claude Code') || x.localeCompare(y));
  if (a.length <= 2) return a.join(', ');
  return a[0] + ' +' + (a.length - 1);
}

// Folders by name, each with a label that tells it apart: two folders called
// app become "app (work)" and "app (home)", with as much of the path as it takes.
function labelFolders(folders) {
  const parents = f => path.dirname(f.root).split(path.sep).filter(Boolean);
  return folders.map(f => {
    const same = folders.filter(o => o !== f && o.name === f.name);
    if (!same.length) return { root: f.root, label: f.name };
    const tail = (o, n) => parents(o).slice(-n).join('/');
    const longest = Math.max(...[f, ...same].map(o => parents(o).length));
    let n = 1;
    while (n < longest && same.some(o => tail(o, n) === tail(f, n))) n++;
    return { root: f.root, label: f.name + ' (' + (tail(f, n) || path.sep) + ')' };
  });
}

const SYNCED = 'synced';
const UNKNOWN = 'unknown';

// The source group a skill belongs in: its owner/repo, synced, or unknown.
function sourceKey(skill) {
  if (skill.synced) return SYNCED;
  return skill.source || UNKNOWN;
}

// Repos A to Z, then synced, then unknown.
function sourceOrder(a, b) {
  const rank = k => (k === SYNCED ? 1 : k === UNKNOWN ? 2 : 0);
  return rank(a) - rank(b) || a.localeCompare(b);
}

// Part of an item's id: the same skill can be in two open folders.
const where = ({ scope, root }) => (scope === 'project' ? 'project:' + root : scope);

class SkillsTree {
  constructor(load) {
    // () => { skills, folders: [{ root, label }], several }: the open folders,
    // and whether the window has more than one.
    this.load = load;
    this.emitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.emitter.event;
    this.state = { skills: [], folders: [], several: false };
    // 'installed' or 'search': which list the view shows.
    this.mode = 'installed';
    this.query = '';
    this.results = [];
    // The MCP servers group: { servers, notes }, from mcp.js.
    this.mcp = { servers: [], notes: [] };
  }

  setMcp(mcp) {
    this.mcp = mcp;
    this.emitter.fire();
  }

  refresh() {
    this.state = this.load();
    this.emitter.fire();
  }

  setMode(mode) {
    this.mode = mode;
    this.emitter.fire();
  }

  setResults(query, results) {
    this.query = query;
    this.results = results;
    if (this.mode === 'search') this.emitter.fire();
  }

  isInstalled(name) {
    return this.state.skills.some(s => s.name === name);
  }

  get skills() {
    return this.state.skills;
  }

  // The skills under one heading: a scope, and for a project its folder.
  inGroup({ scope, root }) {
    return this.state.skills.filter(s => s.scope === scope && s.root === root);
  }

  group(scope, root) {
    return scope === 'project' ? { kind: 'group', scope, root } : { kind: 'group', scope };
  }

  // The heading over a skill or group: "This project" while only one folder is
  // open, the folder's name when there are several.
  groupLabel({ scope, root }) {
    if (scope === 'user') return 'All projects';
    if (!this.state.several) return 'This project';
    const folder = this.state.folders.find(f => f.root === root);
    return folder ? folder.label : path.basename(root);
  }

  getChildren(element) {
    if (!element && this.mode === 'search') {
      // No results yet: return nothing, so the search welcome shows.
      return this.results.map(result => ({ kind: 'result', result }));
    }
    if (!element) {
      // Nothing at all: return no items, so the welcome view shows.
      const mcp = this.mcp.servers.length ? [{ kind: 'mcp' }] : [];
      if (!this.state.skills.length && !this.state.folders.length && !mcp.length) return [];
      const folders = this.state.folders.map(f => this.group('project', f.root))
        .filter(g => !this.state.several || this.inGroup(g).length);
      return [this.group('user'), ...folders, ...mcp];
    }
    if (element.kind === 'mcp') {
      return [...this.mcp.servers.map(server => ({ kind: 'server', server })), ...this.mcp.notes.map(note => ({ kind: 'mcpNote', note }))];
    }
    if (element.kind === 'group') {
      const keys = [...new Set(this.inGroup(element).map(sourceKey))].sort(sourceOrder);
      return keys.map(source => ({ ...this.group(element.scope, element.root), kind: 'source', source }));
    }
    if (element.kind === 'source') {
      return this.inGroup(element)
        .filter(s => sourceKey(s) === element.source)
        .map(skill => ({ kind: 'skill', skill }));
    }
    return [];
  }

  // Needed for reveal(): skill -> source group -> scope group.
  getParent(element) {
    if (element.kind === 'skill') {
      return { ...this.group(element.skill.scope, element.skill.root), kind: 'source', source: sourceKey(element.skill) };
    }
    if (element.kind === 'source') return this.group(element.scope, element.root);
    if (element.kind === 'server' || element.kind === 'mcpNote') return { kind: 'mcp' };
    return undefined;
  }

  getTreeItem(element) {
    if (element.kind === 'result') return this.resultItem(element.result);
    if (element.kind === 'mcp') return this.mcpItem();
    if (element.kind === 'server') return this.serverItem(element);
    if (element.kind === 'mcpNote') return this.mcpNoteItem(element);
    if (element.kind === 'group') {
      const count = this.inGroup(element).length;
      const item = new vscode.TreeItem(this.groupLabel(element), vscode.TreeItemCollapsibleState.Expanded);
      item.id = 'group:' + where(element);
      item.description = count ? String(count) : 'none';
      item.tooltip = element.scope === 'user' ? 'User skills, in every project'
        : this.state.several ? 'Skills in ' + element.root + ', for every agent' : "This project's skills, for every agent";
      item.contextValue = 'group';
      return item;
    }
    if (element.kind === 'source') {
      const count = this.inGroup(element).filter(s => sourceKey(s) === element.source).length;
      const label = element.source === SYNCED ? 'Synced from your Claude account'
        : element.source === UNKNOWN ? 'Source not recorded' : element.source;
      const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = 'source:' + where(element) + ':' + element.source;
      item.description = String(count);
      item.iconPath = new vscode.ThemeIcon(element.source === SYNCED ? 'cloud' : element.source === UNKNOWN ? 'question' : 'github');
      item.tooltip = element.source === SYNCED ? 'Kept in step with the skills in your Claude account'
        : element.source === UNKNOWN ? "Installed without the skills tool, so there's no record of where they came from"
        : 'Installed from github.com/' + element.source;
      item.contextValue = 'source';
      return item;
    }
    const s = element.skill;
    const item = new vscode.TreeItem(s.name, vscode.TreeItemCollapsibleState.None);
    item.id = 'skill:' + where(s) + ':' + s.folder;
    item.iconPath = new vscode.ThemeIcon(s.manualOnly ? 'terminal' : 'book');
    item.description = agentsText(s);
    const tip = new vscode.MarkdownString('', false);
    tip.appendMarkdown('**');
    tip.appendText(s.name);
    tip.appendMarkdown('**\n\n');
    if (s.description) {
      tip.appendText(s.description);
      tip.appendMarkdown('\n\n');
    }
    tip.appendText(s.manualOnly ? 'Runs only when you type /' + s.name : 'Claude can start it on its own when relevant');
    if (s.source) {
      tip.appendMarkdown('\n\n');
      tip.appendText('From ' + s.source);
    }
    const agents = agentsOf(s);
    if (agents.length) {
      tip.appendMarkdown('\n\n');
      tip.appendText((agents.length === 1 ? 'Agent that reads it: ' : 'Agents that read it (' + agents.length + '): ') + agents.join(', '));
    }
    item.tooltip = tip;
    item.accessibilityInformation = {
      label: s.name + (item.description ? ', for ' + item.description : '') + (s.description ? ', ' + s.description : ''),
      role: 'treeitem'
    };
    item.contextValue = s.synced ? 'skill.synced' : 'skill';
    item.command = { command: 'skillsinator.openSkill', title: 'Open SKILL.md', arguments: [element] };
    return item;
  }
}

// SkillsTree.resultItem: one search result. Clicking it opens Details.
SkillsTree.prototype.resultItem = function (r) {
  const installed = this.isInstalled(r.name);
  const item = new vscode.TreeItem(r.name, vscode.TreeItemCollapsibleState.None);
  item.id = 'result:' + r.source + '/' + r.name;
  item.description = [r.source, formatInstalls(r.installs)].filter(Boolean).join('  ·  ');
  item.iconPath = new vscode.ThemeIcon(installed ? 'check' : 'book');
  const tip = new vscode.MarkdownString('', false);
  tip.appendMarkdown('**');
  tip.appendText(r.name);
  tip.appendMarkdown('**\n\n');
  tip.appendText('From ' + r.source + (r.installs != null ? ', ' + formatInstalls(r.installs) : ''));
  tip.appendMarkdown('\n\n');
  tip.appendText(installed ? 'Installed. Click for details.' : 'Click to review it before installing.');
  item.tooltip = tip;
  item.accessibilityInformation = { label: r.name + ' from ' + r.source + (installed ? ', installed' : ''), role: 'treeitem' };
  item.contextValue = 'result';
  item.command = { command: 'skillsinator.openResult', title: 'Details', arguments: [{ kind: 'result', result: r }] };
  return item;
};

// ---- MCP servers: only shown, never started or changed ----

SkillsTree.prototype.mcpItem = function () {
  const item = new vscode.TreeItem('MCP servers', vscode.TreeItemCollapsibleState.Collapsed);
  item.id = 'mcp';
  item.description = String(this.mcp.servers.length);
  item.iconPath = new vscode.ThemeIcon('server');
  item.tooltip = 'MCP servers in the settings of Claude Code, VS Code and Cursor. Only listed: nothing is started, contacted or changed.';
  item.contextValue = 'mcp';
  return item;
};

SkillsTree.prototype.serverItem = function (element) {
  const s = element.server;
  const item = new vscode.TreeItem(s.name, vscode.TreeItemCollapsibleState.None);
  item.id = ['server', where(s), s.app, s.file, s.personal, s.index].join(':');
  const forText = this.groupLabel(s);
  item.description = [s.app, forText, s.runs === 'web' ? 'web address' : s.runs === 'unknown' ? '' : 'this computer'].filter(Boolean).join('  ·  ');
  item.iconPath = new vscode.ThemeIcon(s.runs === 'web' ? 'globe' : s.runs === 'unknown' ? 'question' : 'terminal');
  const lines = [
    runsText(s),
    'For ' + (s.scope === 'user' ? 'all projects' : forText === 'This project' ? 'this project' : forText) + (s.personal ? ', only for you' : ''),
    'Used by ' + s.app,
    'Set in ' + tilde(s.file)
  ];
  if (s.vars.length || s.moreVars) {
    lines.push('Environment variables: ' + [...s.vars, ...(s.moreVars ? [s.moreVars + (s.vars.length ? ' more' : ', names not shown')] : [])].join(', '));
  }
  lines.push('Arguments, headers and values are not shown. Click to open the file, which may hold passwords or keys.');
  const tip = new vscode.MarkdownString('', false);
  tip.appendMarkdown('**');
  tip.appendText(s.name);
  tip.appendMarkdown('**');
  for (const line of lines) {
    tip.appendMarkdown('\n\n');
    tip.appendText(line);
  }
  item.tooltip = tip;
  item.accessibilityInformation = { label: [s.name, ...lines.slice(0, 3)].join(', '), role: 'treeitem' };
  item.contextValue = 'server';
  item.command = { command: 'skillsinator.openMcpSettings', title: 'Open Settings File', arguments: [element] };
  return item;
};

SkillsTree.prototype.mcpNoteItem = function (element) {
  const { file, text } = element.note;
  // Several files are called mcp.json, so its folder goes with it.
  const name = path.basename(file) === 'mcp.json' ? path.basename(path.dirname(file)) + '/mcp.json' : path.basename(file);
  const item = new vscode.TreeItem(name + ' ' + text, vscode.TreeItemCollapsibleState.None);
  item.id = 'mcpNote:' + file + ':' + text;
  item.iconPath = new vscode.ThemeIcon('info');
  item.tooltip = tilde(file) + ' ' + text + '. Click to open it.';
  item.contextValue = 'mcpNote';
  item.command = { command: 'skillsinator.openMcpSettings', title: 'Open Settings File', arguments: [element] };
  return item;
};

module.exports = { SkillsTree, labelFolders, sourceKey, agentsText };
