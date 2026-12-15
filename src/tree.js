// The Installed view: skills grouped by where they apply.

const vscode = require('vscode');

const GROUPS = {
  user: { label: 'All projects', tooltip: 'User skills, in every project' },
  project: { label: 'This project', tooltip: "This project's .claude/skills folder" }
};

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

  getChildren(element) {
    if (!element) {
      // Nothing installed anywhere: return no items, so the welcome view shows.
      if (!this.state.skills.length && !this.state.hasProject) return [];
      const scopes = this.state.hasProject ? ['user', 'project'] : ['user'];
      return scopes.map(scope => ({ kind: 'group', scope }));
    }
    if (element.kind === 'group') {
      return this.state.skills.filter(s => s.scope === element.scope).map(skill => ({ kind: 'skill', skill }));
    }
    return [];
  }

  // Needed for reveal(): a skill's parent is its scope group.
  getParent(element) {
    return element.kind === 'skill' ? { kind: 'group', scope: element.skill.scope } : undefined;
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
    const s = element.skill;
    const item = new vscode.TreeItem(s.name, vscode.TreeItemCollapsibleState.None);
    item.id = 'skill:' + s.scope + ':' + s.folder;
    item.description = s.source || (s.synced ? 'synced' : '');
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

module.exports = { SkillsTree };
