// Minimal stand-in for the `vscode` module, so the extension can be tested
// with plain Node.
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
  ViewColumn: { Active: -1 },
  QuickPickItemKind: { Separator: -1, Default: 0 },
  ProgressLocation: { Notification: 15 },
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  window: {
    createOutputChannel: () => ({ appendLine() {}, append() {}, show() {}, dispose() {} }),
    createTreeView(id, opts) {
      state.treeView = { id, provider: opts.treeDataProvider, selection: [], visible: true, reveal() {}, dispose() {} };
      return state.treeView;
    },
    createWebviewPanel(viewType, title) {
      const posted = [];
      let onMsg;
      const p = {
        viewType, title, posted,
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
    get isTrusted() { return state.trusted !== false; },
    onDidGrantWorkspaceTrust: () => ({ dispose() {} }),
    createFileSystemWatcher(pattern) {
      const noop = () => ({ dispose() {} });
      state.watched.push(pattern.base.fsPath);
      return { pattern, onDidCreate: noop, onDidChange: noop, onDidDelete: noop, dispose() {} };
    },
    onDidChangeWorkspaceFolders: fn => { state.foldersChanged = fn; return { dispose() {} }; },
    getConfiguration: section => ({
      get: key => state.settings[section + '.' + key],
      update: (key, value) => { state.settings[section + '.' + key] = value; return Promise.resolve(); }
    }),
    fs: { delete: (uri, opts) => { state.deleted.push({ uri, opts }); return Promise.resolve(); } }
  },
  env: { openExternal: u => { state.external.push(u.toString()); return Promise.resolve(true); } }
};

const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'vscode') return vscode;
  return load.call(this, request, ...rest);
};

module.exports = { vscode, state };
