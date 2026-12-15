// The Installed view: skills grouped by where they apply (all projects or
// this project), then by where they came from.

const vscode = require('vscode');

const GROUPS = {
  user: { label: 'All projects', tooltip: 'User skills, in every project' },
  project: { label: 'This project', tooltip: "This project's .claude/skills folder" }
};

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

class SkillsTree {
  constructor(load) {
    this.load = load; // () => { skills, hasProject }
    this.emitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.emitter.event;
    this.state = { skills: [], hasProject: false };
  }

  refresh() {
    this.state = this.load();
    this.emitter.fire();
  }

  get skills() {
    return this.state.skills;
  }

  inScope(scope) {
    return this.state.skills.filter(s => s.scope === scope);
  }

  getChildren(element) {
    if (!element) {
      // Nothing installed anywhere: return no items, so the welcome view shows.
      if (!this.state.skills.length && !this.state.hasProject) return [];
      const scopes = this.state.hasProject ? ['user', 'project'] : ['user'];
      return scopes.map(scope => ({ kind: 'group', scope }));
    }
    if (element.kind === 'group') {
      const keys = [...new Set(this.inScope(element.scope).map(sourceKey))].sort(sourceOrder);
      return keys.map(source => ({ kind: 'source', scope: element.scope, source }));
    }
    if (element.kind === 'source') {
      return this.inScope(element.scope)
        .filter(s => sourceKey(s) === element.source)
        .map(skill => ({ kind: 'skill', skill }));
    }
    return [];
  }

  // Needed for reveal(): skill -> source group -> scope group.
  getParent(element) {
    if (element.kind === 'skill') return { kind: 'source', scope: element.skill.scope, source: sourceKey(element.skill) };
    if (element.kind === 'source') return { kind: 'group', scope: element.scope };
    return undefined;
  }

  getTreeItem(element) {
    if (element.kind === 'group') {
      const count = this.state.skills.filter(s => s.scope === element.scope).length;
      const item = new vscode.TreeItem(GROUPS[element.scope].label, vscode.TreeItemCollapsibleState.Expanded);
      item.id = 'group:' + element.scope;
      item.description = count ? String(count) : 'none';
      item.tooltip = GROUPS[element.scope].tooltip;
      item.contextValue = 'group';
      return item;
    }
    if (element.kind === 'source') {
      const count = this.inScope(element.scope).filter(s => sourceKey(s) === element.source).length;
      const label = element.source === SYNCED ? 'Synced from your Claude account'
        : element.source === UNKNOWN ? 'Source not recorded' : element.source;
      const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = 'source:' + element.scope + ':' + element.source;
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
    item.id = 'skill:' + s.scope + ':' + s.folder;
    item.iconPath = new vscode.ThemeIcon(s.manualOnly ? 'terminal' : 'book');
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
    item.tooltip = tip;
    item.accessibilityInformation = {
      label: s.name + (s.description ? ', ' + s.description : ''),
      role: 'treeitem'
    };
    item.contextValue = s.synced ? 'skill.synced' : 'skill';
    item.command = { command: 'skillsinator.openSkill', title: 'Open SKILL.md', arguments: [element] };
    return item;
  }
}

module.exports = { SkillsTree, sourceKey };
