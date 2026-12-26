// Minimal stand-in for the `vscode` module, so the extension can be tested
// with plain Node.
const fs = require('fs');
const Module = require('module');
const path = require('path');

const state = {
  workspaceFolders: null,
  commands: {},
  executed: [],
  treeView: null,
  panels: [],
  messages: [],
  answers: [], // queued replies for show*Message
  quickPicks: [],
  opened: [],
  external: [],
  deleted: [],
  watched: [], // folders given a file watcher
  settings: {}, // skillsinator.* settings
  documents: [], // open text documents
  dialogs: [],
  log: [], // the output channel
  watchers: [], // { file, fire, hear } for each file watcher
  // Tells the watchers of a change on disk as VS Code does: for a whole folder, of the folder only.
  disk: (kind, at) => [...state.watchers].forEach(w => w.hear(kind, at)),
  on: {}, // workspace event listeners, by a short name
  picks: [] // queued replies for showQuickPick
};

class EventEmitter {
  constructor() {
    this.fns = [];
    this.event = fn => {
      this.fns.push(fn);
      return { dispose() {} };
    };
  }
  fire(...a) {
    this.fns.forEach(f => f(...a));
  }
}

const Uri = {
  file: p => ({ fsPath: p, scheme: 'file', path: p, toString: () => 'file://' + p }),
  parse: s => ({ toString: () => s, scheme: s.split(':')[0] }),
  joinPath: (u, ...parts) => Uri.file(path.join(u.fsPath, ...parts))
};

function message(kind) {
  return (text, ...rest) => {
    const opts = rest[0] && typeof rest[0] === 'object' && !Array.isArray(rest[0]) ? rest.shift() : undefined;
    state.messages.push({ kind, text, opts, buttons: rest });
    return Promise.resolve(state.answers.length ? state.answers.shift() : undefined);
  };
}

function quickPick() {
  const handlers = {};
  const on = name => fn => {
    handlers[name] = fn;
    return { dispose() {} };
  };
  const qp = {
    items: [], selectedItems: [], value: '', busy: false, handlers,
    onDidChangeValue: on('value'), onDidAccept: on('accept'), onDidHide: on('hide'), onDidTriggerItemButton: on('button'),
    show() { this.shown = true; },
    hide() { if (handlers.hide) handlers.hide(); },
    dispose() { this.disposed = true; }
  };
  state.quickPicks.push(qp);
  return qp;
}

// Several listeners may share an event: state.on.x() calls them all.
const on = name => fn => {
  const before = state.on[name];
  state.on[name] = (...a) => { if (before) before(...a); fn(...a); };
  return { dispose() {} };
};

const vscode = {
  EventEmitter,
  Uri,
  TreeItem: class { constructor(label, state) { this.label = label; this.collapsibleState = state; } },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon: class { constructor(id) { this.id = id; } },
  MarkdownString: class {
    constructor(v = '') { this.value = v; }
    appendMarkdown(s) { this.value += s; return this; }
    appendText(s) { this.value += s.replace(/[\\`*_{}[\]()#+\-.!<>]/g, '\\$&'); return this; }
  },
  RelativePattern: class { constructor(base, pattern) { this.base = base; this.pattern = pattern; } },
  Range: class { constructor(a, b, c, d) { Object.assign(this, { line: a, start: b, endLine: c, end: d }); } },
  Diagnostic: class { constructor(range, message, severity) { Object.assign(this, { range, message, severity }); } },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  languages: {
    createDiagnosticCollection() {
      const all = state.problems = new Map();
      return {
        set: (uri, list) => all.set(uri.fsPath, { uri, list }), delete: uri => all.delete(uri.fsPath), clear: () => all.clear(),
        forEach: fn => [...all.values()].forEach(v => fn(v.uri, v.list)), dispose() {}
      };
    }
  },
  ViewColumn: { Active: -1 },
  QuickPickItemKind: { Separator: -1, Default: 0 },
  ProgressLocation: { Notification: 15 },
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  window: {
    createOutputChannel: () => ({ appendLine: t => state.log.push(t), append: t => state.log.push(t), show() {}, dispose() {} }),
    createTreeView(id, opts) {
      state.treeView = { id, provider: opts.treeDataProvider, selection: [], visible: state.viewVisible !== false, onDidChangeVisibility(fn) { state.showView = () => fn({ visible: true }); return { dispose() {} }; }, reveal() {}, dispose() {} };
      return state.treeView;
    },
    createWebviewPanel(viewType, title) {
      const posted = [];
      let onMsg;
      const p = {
        viewType, title, posted,
        // VS Code 1.85, the oldest supported, shows nothing for a ThemeIcon here.
        set iconPath(icon) { if (icon instanceof vscode.ThemeIcon) throw new Error('no ThemeIcon for a panel'); },
        webview: {
          cspSource: 'vscode-resource:',
          asWebviewUri: u => u.fsPath,
          postMessage: m => { posted.push(m); return Promise.resolve(true); },
          onDidReceiveMessage: fn => { onMsg = fn; return { dispose() {} }; },
          html: ''
        },
        receive: m => onMsg(m),
        onDidDispose: fn => { p.disposeFn = fn; return { dispose() {} }; },
        reveal() {},
        dispose() { if (p.disposeFn) p.disposeFn(); }
      };
      state.panels.push(p);
      return p;
    },
    onDidChangeWindowState: on('windowState'),
    get activeTextEditor() { return state.editor; },
    showOpenDialog: opts => { state.dialogs.push(opts); return Promise.resolve(state.pickedFolder && [Uri.file(state.pickedFolder)]); },
    showInformationMessage: message('info'),
    showWarningMessage: message('warning'),
    showErrorMessage: message('error'),
    showQuickPick: (items, opts) => {
      state.lastQuickPick = { items, opts };
      return Promise.resolve(state.picks.length ? state.picks.shift()(items) : undefined);
    },
    createQuickPick: quickPick,
    showTextDocument: (uri, opts) => { state.opened.push({ uri, opts }); return Promise.resolve(); },
    withProgress: (_opts, task) => task({ report() {} }, { onCancellationRequested: () => ({ dispose() {} }) })
  },
  commands: {
    registerCommand(id, fn) { state.commands[id] = fn; return { dispose() {} }; },
    executeCommand(id, ...args) { state.executed.push([id, ...args]); return Promise.resolve(); }
  },
  workspace: {
    get workspaceFolders() { return state.workspaceFolders; },
    get textDocuments() { return state.documents; },
    onDidOpenTextDocument: on('open'), onDidChangeTextDocument: on('change'), onDidSaveTextDocument: on('save'),
    onDidCloseTextDocument: on('close'), onDidDeleteFiles: on('deleteFiles'), onDidChangeConfiguration: on('config'),
    get isTrusted() { return state.trusted !== false; },
    onDidGrantWorkspaceTrust: () => ({ dispose() {} }),
    createFileSystemWatcher(pattern) {
      state.watched.push(pattern.base.fsPath);
      const fns = { create: [], change: [], delete: [] };
      const add = kind => fn => { fns[kind].push(fn); return { dispose() {} }; };
      const base = pattern.base.fsPath;
      const name = pattern.pattern;
      // As in VS Code, a watcher on a folder that wasn't there never says anything.
      const there = fs.existsSync(base);
      const file = path.join(base, name);
      const covers = at => (name.startsWith('**') ? at.startsWith(base + path.sep) && (name === '**' || path.basename(at) === path.basename(name)) : at === file);
      const hear = (kind, at) => { if (there && covers(at)) fns[kind].forEach(f => f(Uri.file(at))); };
      const watcher = { file, hear, fire: () => hear('change', file) };
      state.watchers.push(watcher);
      return { pattern, onDidCreate: add('create'), onDidChange: add('change'), onDidDelete: add('delete'), dispose() { state.watchers.splice(state.watchers.indexOf(watcher), 1); } };
    },
    onDidChangeWorkspaceFolders: fn => { state.foldersChanged = fn; return { dispose() {} }; },
    getConfiguration: section => ({
      get: key => state.settings[section + '.' + key],
      update: (key, value) => { state.settings[section + '.' + key] = value; return Promise.resolve(); }
    }),
    fs: { delete: (uri, opts) => { state.deleted.push({ uri, opts }); return Promise.resolve(); } }
  },
  env: { clipboard: { writeText: t => { state.clipboard = t; return Promise.resolve(); } }, openExternal: u => { state.external.push(u.toString()); return Promise.resolve(true); } }
};

const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'vscode') return vscode;
  return load.call(this, request, ...rest);
};

module.exports = { vscode, state };
