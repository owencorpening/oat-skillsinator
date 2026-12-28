// OAT Skillsinator: browse, review and install agent skills from VS Code.

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const inventory = require('./inventory');
const { reviewFolder, findSkillFolder, formatBytes } = require('./review');
const { search, formatInstalls, skillsShUrl, REPO_RE } = require('./search');
const cli = require('./cli');
const { AGENTS, COMMON_COUNT, cleanAgents, agentNames, skillsFolder } = require('./agents');
const { fetchAudit, flaggedText } = require('./audit');
const { summarize, readFacts, day } = require('./summary');
const { suggest, lookalikes } = require('./suggest');
const { SkillsTree, labelFolders } = require('./tree');
const { DetailsPanel } = require('./details');
const { zipSkill, saveZip } = require('./claudezip');
const { startSkillChecks } = require('./skillcheck');
const mcp = require('./mcp');
const { follow } = require('./follow');

const FEW_INSTALLS = 1000;
const REVEAL = 'Reveal Folder';
const CLAUDE_AI = 'https://claude.ai';

// Windows won't delete a file that is open, by Git or a virus scanner. What
// stays is deleted the next time Skillsinator starts.
function removeDownload(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {
    // Next time.
  }
}

function activate(context) {
  const output = vscode.window.createOutputChannel('Skillsinator');
  const reviewsRoot = path.join(context.globalStorageUri.fsPath, 'reviews');
  startSkillChecks(context, {
    folderOfNode: node => node && node.skill && node.skill.folder,
    log: text => output.appendLine(text)
  });

  // Opening a SKILL.md starts the extension too, only to check it. The rest,
  // which runs the skills CLI, waits for the Skills view or one of its commands.
  let started = false;
  function start() {
    if (started) return;
    started = true;
    // Downloads left by an earlier session (VS Code closed mid-review).
    removeDownload(reviewsRoot);
    loadAgentListing();
    watchMcp();
  }
  const register = (id, fn) => vscode.commands.registerCommand(id, (...args) => {
    start();
    return fn(...args);
  });

  // Every open folder on this computer: { root, label }.
  const openFolders = () => labelFolders((vscode.workspace.workspaceFolders || [])
    .filter(f => f.uri.scheme === 'file')
    .map(f => ({ root: f.uri.fsPath, name: f.name || path.basename(f.uri.fsPath) })));
  // The project to install into. Only for when a single folder is open.
  const projectRoot = () => {
    const f = vscode.workspace.workspaceFolders;
    return f && f.length && f[0].uri.scheme === 'file' ? f[0].uri.fsPath : undefined;
  };
  const projectName = () => path.basename(projectRoot() || '');
  // In Restricted Mode nothing runs inside the project: npx there would read
  // the project's own npm settings. Listing its skills is still fine.
  const trusted = () => vscode.workspace.isTrusted !== false;
  async function needTrust() {
    const pick = await vscode.window.showInformationMessage(
      "Changing this project's skills needs a trusted folder. Skills for all projects still work.",
      'Manage Workspace Trust'
    );
    if (pick) vscode.commands.executeCommand('workbench.trust.manage');
  }
  // With several folders open, "this project" would quietly mean the first
  // one, so project installs are offered only when one folder is open.
  const singleFolder = () => (vscode.workspace.workspaceFolders || []).length === 1;
  // Where an installed skill is: always the folder it is listed under.
  const folderLabel = root => (openFolders().find(f => f.root === root) || { label: path.basename(root) }).label;
  const whereText = skill => (skill.scope === 'user' ? 'all projects' : folderLabel(skill.root));
  // The same in the picker and in Details, where one open folder is "this project".
  const placeText = skill => (skill.scope === 'project' && singleFolder() ? 'this project' : whereText(skill));
  const forText = scope => (scope === 'user' ? 'all projects' : projectName() + ' only');

  // Other agents' skills, from the skills CLI's own listing: null until it
  // has answered (or if Node isn't installed), so the list shows Claude
  // Code's skills straight away and adds the rest when they arrive.
  const listing = { user: null, projects: new Map() }; // projects: by folder
  let watchers = [];
  let seenOnDisk = '';
  const tree = new SkillsTree(() => {
    watchers.forEach(w => w.check());
    const folders = openFolders();
    let skills = inventory.listSkills({ projectRoots: folders.map(f => f.root) });
    seenOnDisk = JSON.stringify(skills);
    if (listing.user) skills = inventory.mergeAgentListing(skills, listing.user, 'user');
    for (const { root } of folders) {
      if (listing.projects.has(root)) skills = inventory.mergeAgentListing(skills, listing.projects.get(root), 'project', root);
    }
    return { skills, folders, several: (vscode.workspace.workspaceFolders || []).length > 1 };
  });

  let listingRun = null;
  let listingAgain = false;
  let listingWarned = false;
  // Ask the CLI for every agent's skills (one run at a time; a request made
  // meanwhile runs once more afterwards). Never inside an untrusted project.
  function loadAgentListing() {
    if (!started) return Promise.resolve();
    if (listingRun) {
      listingAgain = true;
      return listingRun;
    }
    listingRun = (async () => {
      const roots = trusted() ? openFolders().map(f => f.root) : [];
      for (const root of listing.projects.keys()) if (!roots.includes(root)) listing.projects.delete(root);
      for (const [scope, cwd] of [['user', os.homedir()], ...roots.map(root => ['project', root])]) {
        let parsed = null;
        try {
          const res = await cli.run('npx', cli.listArgs({ scope }), { cwd, timeoutMs: 60000 });
          if (res.code === 0) parsed = inventory.parseListing(res.stdout);
          if (!parsed && !listingWarned) {
            listingWarned = true;
            output.appendLine("Couldn't list other agents' skills (skills CLI exit " + res.code + '). Showing Claude Code skills only.');
          }
        } catch (e) {
          if (!listingWarned) {
            listingWarned = true;
            output.appendLine("Couldn't list other agents' skills: " + cli.redact(e.message) + '. Showing Claude Code skills only.');
          }
        }
        if (parsed) {
          if (scope === 'user') listing.user = parsed;
          else listing.projects.set(cwd, parsed);
        }
        // Each folder is one run of the CLI, so show what is known so far.
        tree.refresh();
        rerender();
      }
    })().finally(() => {
      listingRun = null;
      if (listingAgain) {
        listingAgain = false;
        loadAgentListing();
      }
    });
    return listingRun;
  }
  const view = vscode.window.createTreeView('skillsinator.installed', { treeDataProvider: tree });
  context.subscriptions.push(output, view);

  // ---- Installed or Search Results ---------------------------------------
  function setMode(mode) {
    tree.setMode(mode);
    vscode.commands.executeCommand('setContext', 'skillsinator.mode', mode);
    view.title = mode === 'search' ? 'Search Results' : 'Installed';
    view.description = mode === 'search' && tree.query ? '“' + tree.query + '”' : undefined;
  }
  setMode('installed');

  // ---- Keep the list current -------------------------------------------
  let refreshTimer;
  const refreshSoon = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      tree.refresh();
      rerender();
      loadAgentListing();
    }, 300);
  };
  const watch = () => {
    watchers.forEach(w => w.dispose());
    const dirs = [inventory.userSkillsDir(), ...openFolders().map(f => inventory.projectSkillsDir(f.root))];
    watchers = dirs.map(dir => follow(dir, refreshSoon, isAboutSkills));
  };
  // Of all changes in a skills folder, those that can change the list: a SKILL.md, or a folder that may hold one.
  function isAboutSkills(uri, gone) {
    const at = uri.fsPath;
    if (path.basename(at) === 'SKILL.md') return true;
    if (gone) return tree.skills.some(s => s.folder === at || s.folder.startsWith(at + path.sep));
    try {
      return fs.statSync(at).isDirectory();
    } catch {
      return false;
    }
  }
  watch();
  context.subscriptions.push(
    { dispose: () => { clearTimeout(refreshTimer); watchers.forEach(w => w.dispose()); } },
    // VS Code can miss a change in folders that were made in one go. Coming back
    // to the window is when that would show, so the folders are read again then.
    vscode.window.onDidChangeWindowState(({ focused }) => {
      if (!focused) return;
      const now = JSON.stringify(inventory.listSkills({ projectRoots: openFolders().map(f => f.root) }));
      if (now !== seenOnDisk) refreshSoon();
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      rerender();
      loadAgentListing();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      watch();
      watchMcp();
      refreshSoon();
    })
  );
  // ---- MCP servers ------------------------------------------------------
  // Only listed. Kept apart from the skills refresh: Claude Code rewrites
  // ~/.claude.json all the time, and that must not run the skills CLI.
  const showsMcp = () => vscode.workspace.getConfiguration('skillsinator').get('showMcpServers') !== false;
  const mcpOptions = () => {
    const name = vscode.env.appName || '';
    return {
      roots: openFolders().map(f => f.root),
      // <User folder>/globalStorage/<this extension>
      codeUserDir: path.dirname(path.dirname(context.globalStorageUri.fsPath)),
      editor: !name || name === 'Visual Studio Code' ? 'VS Code' : name
    };
  };
  let mcpShown = '';
  function loadMcp() {
    if (!started) return;
    let found = { servers: [], notes: [], missing: 0 };
    let log = '';
    if (showsMcp()) {
      try {
        found = mcp.listServers(mcpOptions());
        log = 'MCP servers: ' + found.servers.length + ' listed, ' + found.missing + ' settings files not there (normal).' +
          found.notes.map(n => '\n  ' + mcp.tilde(n.file) + ' ' + n.text + '.').join('');
      } catch {
        // Not the error itself: it could quote the file.
        log = "MCP servers: couldn't be listed.";
      }
    }
    const now = JSON.stringify(found);
    if (now === mcpShown) return;
    mcpShown = now;
    if (log) output.appendLine(log);
    tree.setMcp(found);
  }
  let mcpTimer;
  const loadMcpSoon = () => {
    clearTimeout(mcpTimer);
    mcpTimer = setTimeout(loadMcp, 300);
  };
  let mcpWatchers = [];
  function watchMcp() {
    if (!started) return;
    mcpWatchers.forEach(w => w.dispose());
    const files = showsMcp() ? [...new Set(mcp.settingsFiles(mcpOptions()).map(f => f.file))] : [];
    mcpWatchers = files.map(file => follow(file, loadMcpSoon));
    loadMcp();
  }
  context.subscriptions.push(
    { dispose: () => { clearTimeout(mcpTimer); mcpWatchers.forEach(w => w.dispose()); } },
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('skillsinator.showMcpServers')) watchMcp(); })
  );

  tree.refresh();
  if (view.visible) start();
  else context.subscriptions.push(view.onDidChangeVisibility(e => { if (e.visible) start(); }));

  // ---- Details panel ----------------------------------------------------
  const panel = new DetailsPanel(context.extensionUri, {
    onMessage: (msg, target) => handleMessage(msg, target),
    onDispose: target => cleanup(target)
  });

  function cleanup(target) {
    if (target && target.downloadDir) {
      removeDownload(target.downloadDir);
      target.downloadDir = undefined;
    }
  }

  function installedMatches(target) {
    return tree.skills.filter(s => s.name === target.name && (!target.source || !s.source || s.source === target.source));
  }

  function stateFor(target) {
    const installed = installedMatches(target);
    const r = target.review;
    const state = {
      phase: target.phase,
      error: target.error,
      canRetry: target.kind === 'remote',
      working: target.working,
      name: target.name,
      source: target.source,
      installsText: formatInstalls(target.installs),
      fewInstalls: target.installs != null && target.installs < FEW_INSTALLS,
      installedIn: [...new Set(installed.map(placeText))],
      review: r && Object.assign({}, r, { sizeText: formatBytes(r.totalBytes) }),
      summary: r && summarize({
        review: r,
        facts: target.facts,
        audit: target.audit,
        installs: target.installs,
        source: target.source,
        installed: target.kind === 'installed',
        changed: target.changed,
        installedOn: target.installedOn
      }),
      canPackage: !!r
    };
    if (target.kind === 'remote') {
      // A scope is done only if the skill there already reaches every agent
      // it would install for.
      const wanted = agentNames(savedAgents(), true);
      const done = scope => installed.some(s => s.scope === scope && wanted.every(n => inventory.agentsOf(s).includes(n)));
      state.canInstallUser = !!r && !done('user');
      state.projectName = projectName();
      state.canInstallProject = !!r && !!projectRoot() && singleFolder() && !done('project') && trusted();
      if (r && !state.canInstallUser && !state.canInstallProject) state.note = 'Already installed everywhere it can go.';
      if (r && projectRoot() && singleFolder() && !trusted() && !done('project')) {
        state.note = 'Installing into ' + projectName() + ' only needs a trusted folder (Restricted Mode is on).';
      }
      if (r && projectRoot() && !singleFolder() && state.canInstallUser) {
        state.note = 'Several folders are open, so skills install for all projects. To install into one project only, open just that folder.';
      }
    } else {
      state.installedFolder = target.skill.folder;
      state.canRemove = !target.skill.synced;
      if (target.skill.synced) state.note = 'Synced from your Claude account. Manage it there.';
      state.reviewNote = 'Reviewed from the installed copy.';
    }
    return state;
  }

  function rerender() {
    if (!panel.target) return;
    const t = panel.target;
    if (t.kind === 'installed') {
      // Follow the skill if it was removed or reinstalled.
      const now = tree.skills.find(s => s.folder === t.skill.folder && s.scope === t.skill.scope && s.root === t.skill.root);
      if (!now) {
        t.gone = true;
        t.phase = 'error';
        t.error = t.name + ' is no longer installed.';
      } else if (t.gone) {
        // Back again, perhaps as another version: review what is there now.
        t.gone = false;
        t.skill = now;
        reviewInstalled(t);
      } else t.skill = now;
    }
    panel.update(t, stateFor(t));
  }

  // skills.sh's security audits, fetched alongside the review of a search
  // result, or when asked for on an installed skill. Only for skills with a
  // GitHub source; the panel updates when they arrive.
  function loadAudit(target) {
    target.audit = undefined;
    if (!REPO_RE.test(target.source || '')) return;
    const asked = (target.audit = { loading: true });
    fetchAudit(target.source, target.name).then(a => {
      if (target.audit !== asked) return; // a newer request took over
      target.audit = a;
      panel.update(target, stateFor(target));
    });
  }

  function showInstalled(skill) {
    const target = { kind: 'installed', name: skill.name, source: REPO_RE.test(skill.source) ? skill.source : '', installs: null, skill };
    panel.show(target, 'Skill: ' + skill.name);
    reviewInstalled(target);
    panel.update(target, stateFor(target));
  }

  function reviewInstalled(target) {
    const { skill } = target;
    target.error = undefined;
    try {
      target.review = reviewFolder(skill.folder);
      target.facts = readFacts(skill.folder);
      target.installedOn = inventory.installedOn(skill);
      target.phase = 'ready';
    } catch (e) {
      target.phase = 'error';
      target.error = e.message;
    }
  }

  async function showRemote(result) {
    const target = { kind: 'remote', name: result.name, source: result.source, installs: result.installs };
    panel.show(target, 'Skill: ' + result.name);
    await reviewRemote(target);
  }

  async function reviewRemote(target) {
    cleanup(target);
    loadAudit(target);
    target.phase = 'reviewing';
    target.review = undefined;
    target.folder = undefined;
    target.error = undefined;
    panel.update(target, stateFor(target));
    const dir = path.join(reviewsRoot, crypto.randomBytes(8).toString('hex'));
    target.downloadDir = dir;
    try {
      fs.mkdirSync(reviewsRoot, { recursive: true });
      output.appendLine('$ ' + cli.display('git', cli.cloneArgs(target.source, dir)));
      const res = await cli.run('git', cli.cloneArgs(target.source, dir), { timeoutMs: 120000 });
      if (res.code !== 0) {
        if (res.output) output.appendLine(cli.redact(res.output.trim()));
        throw new Error("Couldn't download " + target.source + ' from GitHub. ' + whyNoDownload(res));
      }
      const folder = findSkillFolder(dir, target.name);
      if (!folder) throw new Error('No skill called ' + target.name + ' in ' + target.source + '. It may have moved or been renamed: look for it on GitHub.');
      target.folder = folder;
      target.review = reviewFolder(folder);
      target.facts = readFacts(folder, dir);
      target.changed = await lastChange(dir);
      target.phase = 'ready';
    } catch (e) {
      target.phase = 'error';
      const noGit = e.code === 'ENOENT' && /^spawn/.test(e.syscall || '');
      target.error = noGit ? 'Reviewing needs Git, which wasn’t found. Install Git, then try again.' : cli.redact(e.message);
      output.appendLine(target.error);
    }
    // The download is only needed while this skill is on screen. Closing it
    // deletes the folder, but Git may have written more since.
    if (!panel.isShowing(target)) {
      cleanup(target);
      removeDownload(dir);
    }
    panel.update(target, stateFor(target));
  }

  // A missing date is only "not known": it never stops a review.
  async function lastChange(dir) {
    try {
      const res = await cli.run('git', cli.lastChangeArgs(dir), { timeoutMs: 5000 });
      return res.code === 0 ? day((res.stdout || '').trim()) : '';
    } catch {
      return '';
    }
  }

  // What went wrong with a download, and what to do about it.
  function whyNoDownload(res) {
    const said = String(res.output || '');
    if (res.timedOut) return 'It took too long and was stopped. Check your internet connection, then try again.';
    if (/could not read Username|Authentication failed|Repository not found/i.test(said)) return 'The repository is private, or no longer there.';
    if (cli.isOffline(said)) return 'Check your internet connection, then try again.';
    const last = cli.forMessage(said.trim().split(/\r?\n/).pop());
    return (last ? 'Git said: ' + last.replace(/\.$/, '') + '. ' : '') + 'Try again, or see Skills: Show Output.';
  }

  // How a run of the skills CLI ended, when it didn't work.
  const howItEnded = res => (res.error ? cli.forMessage(res.error.message).replace(/\.$/, '')
    : res.timedOut ? 'it took too long and was stopped'
      : cli.isOffline(res.output) ? "it couldn't connect. Check your internet connection"
        : 'the skills CLI stopped with ' + (res.code === null || res.code === undefined ? 'no exit code' : 'exit code ' + res.code));
  const whatNow = res => (res.error || String(res.output || '').trim()
    ? '. Choose Show output to see what it said, then try again.'
    : '. It printed nothing. Choose Show output for the command, to run it in a terminal, or try again.');
  // Changes when a skill's folder is written again.
  const stamp = folder => {
    try {
      const s = fs.statSync(path.join(folder, 'SKILL.md'));
      return [s.ino, s.ctimeMs, s.size].join();
    } catch {
      return '';
    }
  };
  const noTool = e => !!e && e.code === 'ENOENT';

  function warningsText(r) {
    if (!r) return '';
    const w = [];
    if (r.codeFiles.length) w.push('it has ' + r.codeFiles.length + ' file' + (r.codeFiles.length === 1 ? '' : 's') + ' that can run code');
    if (r.downloads.length) w.push('it mentions downloads or installs');
    if (r.hooks.length) w.push('it mentions hooks');
    if (r.truncated || r.unread.length) w.push('some of it was too big to check');
    if (r.steering.length) {
      w.push(r.steering.length + (r.moreSteering ? '+' : '') + ' line' + (r.steering.length === 1 ? '' : 's') +
        ' may try to steer the agent (possible, not certain; Details lists ' + (r.steering.length === 1 ? 'it' : 'them') + ')');
    }
    return w.length ? 'Check before installing: ' + w.join(', ') + '.\n\n' : '';
  }

  const savedAgents = () => cleanAgents(vscode.workspace.getConfiguration('skillsinator').get('installFor'));

  // Multi-select list of agents, the current choice ticked. Resolves the new
  // choice, or undefined if the user cancels or unticks everything. For all
  // projects, each agent's folder is shown where it is known for certain.
  async function chooseAgents(current, scope) {
    const item = a => {
      const folder = scope === 'user' ? skillsFolder(a.id, { home: os.homedir() }) : '';
      return {
        label: a.name,
        description: a.id === 'universal' ? 'the shared .agents/skills folder' : a.id,
        ...(folder ? { detail: 'Reads ' + mcp.tilde(folder) } : {}),
        id: a.id,
        picked: current.includes(a.id)
      };
    };
    const items = [
      ...AGENTS.slice(0, COMMON_COUNT).map(item),
      { label: 'More agents', kind: vscode.QuickPickItemKind.Separator },
      ...AGENTS.slice(COMMON_COUNT).map(item)
    ];
    const picked = await vscode.window.showQuickPick(items, {
      canPickMany: true,
      matchOnDescription: true,
      title: 'Install skills for which agents?',
      placeHolder: 'Pick one or more. Your choice is kept for next time.'
    });
    if (!picked || !picked.length) return undefined;
    const ids = new Set(picked.map(p => p.id));
    return AGENTS.filter(a => ids.has(a.id)).map(a => a.id);
  }

  async function install(target, scope) {
    if (scope === 'project' && !singleFolder()) return;
    if (scope === 'project' && !trusted()) return needTrust();
    const cwd = scope === 'user' ? os.homedir() : projectRoot();
    if (!cwd) return;
    // Only what was reviewed, and not twice at once. The page hides the button,
    // but a click can arrive late.
    const reviewed = () => target.phase === 'ready' && !!target.review;
    if (!reviewed()) return;
    const where = forText(scope);
    // The CLI empties the folder of a skill with this name before it installs.
    const there = tree.skills.find(s => s.name === target.name && s.scope === scope && (scope === 'user' || s.root === cwd));
    const replaces = there ? 'A skill called ' + target.name + ' is already there' + (there.source ? ', from ' + there.source : '') +
      '. Installing replaces it, with any changes you made.\n\n' : '';
    const audited = flaggedText(target.audit);
    const flagged = replaces + (audited ? 'skills.sh security audits flag it: ' + audited + '.\n\n' : '') + warningsText(target.review);
    const ask = flagged ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
    let agents = savedAgents();
    let args;
    for (;;) {
      try {
        args = cli.addArgs({ source: target.source, skill: target.name, scope, agents });
      } catch (e) {
        vscode.window.showErrorMessage(e.message + '. Nothing was installed.');
        return;
      }
      const pick = await ask(
        'Install ' + target.name + ' for ' + where + '?',
        { modal: true, detail: flagged + 'For: ' + agentNames(agents) + '.\n\nThis runs:\n' + cli.display('npx', args) },
        'Install',
        'Change Agents…'
      );
      if (pick === 'Install') break;
      if (pick !== 'Change Agents…') return;
      const chosen = await chooseAgents(agents, scope);
      if (chosen) {
        agents = chosen;
        try {
          await vscode.workspace.getConfiguration('skillsinator').update('installFor', agents, vscode.ConfigurationTarget.Global);
        } catch {
          // Not waited for: the install goes on with the choice.
          vscode.window.showWarningMessage("Your choice of agents is used now, but couldn't be saved for next time. Check your settings.json for mistakes.");
        }
      }
    }
    if (!reviewed()) return;
    // Only a copy in the folder the CLI installs to is one it would replace.
    const old = there && path.dirname(there.folder) === (scope === 'user' ? inventory.userSkillsDir() : inventory.projectSkillsDir(cwd)) ? there.folder : '';
    const before = old && stamp(old);

    target.phase = 'working';
    target.working = 'Installing ' + target.name + '…';
    panel.update(target, stateFor(target));
    output.appendLine('$ ' + cli.display('npx', args) + '   (in ' + cwd + ')');
    let res;
    try {
      res = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Installing ' + target.name, cancellable: true },
        (_p, token) => cli.run('npx', args, { cwd, token, onData: t => output.append(t) })
      );
    } catch (e) {
      res = { code: -1, error: e };
      output.appendLine(cli.redact(e.message));
    }
    target.phase = 'ready';
    tree.refresh();
    loadAgentListing();
    // Claude Code's folders are read straight away; other agents' only once
    // the CLI's listing comes back, so for them its exit code is the check.
    const forClaude = agents.includes('claude-code');
    const present = tree.skills.some(s => s.name === target.name && s.scope === scope && !s.otherAgents);
    // A copy that was there before says nothing about a run that failed, nor one
    // the run didn't touch. A run that was stopped may have left half a skill.
    const same = !!before && stamp(old) === before;
    const finished = !res.cancelled && !res.timedOut && !res.error && typeof res.code === 'number';
    const ok = finished && (forClaude
      ? present && !same && (res.code === 0 || (!there && agents.length > 1))
      : res.code === 0);
    panel.update(target, stateFor(target));
    if (res.cancelled) {
      vscode.window.showInformationMessage('Installing ' + target.name + ' was cancelled. Part of it may be there: check the list before you try again.');
    } else if (ok) {
      const next = agents.length === 1 && forClaude
        ? 'Start a new Claude Code session to use it.'
        : 'Start a new session in ' + agentNames(agents) + ' to use it.';
      const problem = res.code !== 0 && agents.length > 1 ? ' The skills CLI reported a problem for another agent; see the output.' : '';
      const open = await vscode.window.showInformationMessage(
        // Other agents' folders aren't read here, so for them it is the CLI's word.
        (forClaude ? 'Installed ' + target.name + ' for ' + where : 'The skills CLI says it installed ' + target.name + ' for ' + where) + '. ' + next + problem,
        ...(forClaude ? ['Show in list'] : [])
      );
      if (open) {
        // reveal() opens the scope and source groups on the way.
        const skill = tree.skills.find(s => s.name === target.name && s.scope === scope);
        if (skill) view.reveal({ kind: 'skill', skill }, { select: true, focus: true, expand: true });
      }
    } else if (noTool(res.error)) {
      needNode();
    } else {
      const why = res.code !== 0 ? howItEnded(res)
        : same ? 'the command finished, but the copy that was there is unchanged'
          : "the command finished, but the skill isn't in the list";
      const half = forClaude && present && !same ? '. Part of it may be there' : '';
      const more = await vscode.window.showErrorMessage(
        target.name + " didn't install: " + why + half + whatNow(res), 'Show output');
      if (more) output.show(true);
    }
  }

  // ---- Package for claude.ai ------------------------------------------
  // claude.ai can't be written to from here, so the skill goes into a zip in
  // Downloads for the user to upload. Same review and same kind of
  // confirmation as Install; nothing is written without an OK.
  const downloadsDir = () => path.join(os.homedir(), 'Downloads');

  async function packageForClaudeAi(target) {
    const folder = target.kind === 'remote' ? target.folder : target.skill && target.skill.folder;
    if (!target.review || !folder) return;
    const r = target.review;
    const audited = flaggedText(target.audit);
    const flagged = (audited ? 'skills.sh security audits flag it: ' + audited + '.\n\n' : '') + warningsText(r);
    const ask = flagged ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
    const pick = await ask(
      'Package ' + target.name + ' for claude.ai?',
      {
        modal: true,
        detail: flagged + 'Saves ' + target.name + '.zip to your Downloads folder, for you to upload in claude.ai. Nothing is installed here.'
      },
      'Package'
    );
    if (pick !== 'Package') return;
    let file;
    try {
      // The download may have been cleared if another skill was opened meanwhile.
      if (!fs.existsSync(path.join(folder, 'SKILL.md'))) throw new Error('its files are no longer here. Open it again and retry');
      file = saveZip(downloadsDir(), target.name, zipSkill(folder, target.name));
    } catch (e) {
      vscode.window.showErrorMessage("Couldn't package " + target.name + ': ' + e.message.replace(/\.$/, '') + '.');
      return;
    }
    output.appendLine('Packaged ' + target.name + ' for claude.ai: ' + file);
    const partly = r.codeFiles.length || r.downloads.length ? ' Some parts may not run in claude.ai.' : '';
    const next = await vscode.window.showInformationMessage(
      path.basename(file) + ' saved to Downloads. In claude.ai: Explore → Plugins → Add → Upload plugin.' + partly,
      'Show in folder',
      'Open claude.ai'
    );
    if (next === 'Show in folder') vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file));
    else if (next === 'Open claude.ai') vscode.env.openExternal(vscode.Uri.parse(CLAUDE_AI));
  }

  async function remove(skill) {
    if (skill.synced) return;
    if (skill.scope === 'project' && !trusted()) return needTrust();
    const where = whereText(skill);
    // The CLI goes by name, in the agent's own folder. A copy kept deeper, in a
    // group, has the same name: the CLI would take the other one.
    const top = skill.scope === 'user' ? inventory.userSkillsDir() : inventory.projectSkillsDir(skill.root);
    const useCli = !!skill.source && skill.name === path.basename(skill.folder) &&
      (!!skill.otherAgents || path.dirname(skill.folder) === top);
    let args;
    if (useCli) {
      try {
        args = cli.removeArgs({ skill: skill.name, scope: skill.scope, everyAgent: !!skill.otherAgents });
      } catch {
        args = undefined;
      }
    }
    const others = skill.otherAgents ? inventory.agentsOf(skill) : [];
    const forWhom = others.length ? 'For every agent that reads it: ' + others.join(', ') + '.\n\n' : '';
    const detail = forWhom + (args
      ? 'This runs:\n' + cli.display('npx', args)
      : trashText(skill.folder));
    const pick = await vscode.window.showWarningMessage('Remove ' + skill.name + ' from ' + where + '?', { modal: true, detail }, 'Remove');
    if (pick !== 'Remove') return;
    let res = { code: 0 };
    try {
      if (args) {
        const cwd = skill.scope === 'user' ? os.homedir() : skill.root;
        output.appendLine('$ ' + cli.display('npx', args) + '   (in ' + cwd + ')');
        res = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: 'Removing ' + skill.name },
          () => cli.run('npx', args, { cwd, onData: t => output.append(t) })
        );
      } else {
        await vscode.workspace.fs.delete(vscode.Uri.file(skill.folder), { recursive: true, useTrash: true });
      }
    } catch (e) {
      tree.refresh();
      rerender();
      if (args && noTool(e)) return needNode();
      vscode.window.showErrorMessage("Couldn't remove " + skill.name + ': ' + cli.forMessage(e.message).replace(/\.$/, '') +
        '. Right-click it and choose ' + REVEAL + ' to look at its folder.');
      return;
    }
    tree.refresh();
    rerender();
    loadAgentListing();
    if (fs.existsSync(skill.folder)) {
      const more = await vscode.window.showErrorMessage(
        skill.name + ' is still installed: ' + (res.code === 0 ? 'the command finished, but its folder is still there' : howItEnded(res)) +
        whatNow(res), 'Show output');
      if (more) output.show(true);
    } else {
      vscode.window.showInformationMessage('Removed ' + skill.name + ' from ' + where + '.');
    }
  }

  // What goes to the trash, named by where it really is: a link on its own, or
  // a folder that is reached through one.
  function trashText(folder) {
    let real = folder;
    let isLink = false;
    try {
      isLink = fs.lstatSync(folder).isSymbolicLink();
      real = fs.realpathSync(folder);
    } catch {
      // Gone already: the removal will say so.
    }
    if (isLink) return 'Moves only the link to the trash:\n' + folder + '\n\nThe folder it points to stays:\n' + real;
    return 'Moves this folder to the trash:\n' + folder + (real === folder ? '' : '\n\nIt is reached through a link. The folder itself is:\n' + real);
  }

  async function needNode() {
    const pick = await vscode.window.showErrorMessage(
      'Installing and removing skills needs Node.js (it runs npx), which wasn’t found.',
      'Get Node.js'
    );
    if (pick) vscode.env.openExternal(vscode.Uri.parse('https://nodejs.org/'));
  }

  async function openFile(file) {
    try {
      await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true });
    } catch (e) {
      vscode.window.showErrorMessage("Couldn't open " + path.basename(file) + ': ' + e.message.replace(/\.$/, '') +
        '. If it was moved or deleted, choose Refresh in the Skills view.');
    }
  }

  function handleMessage(msg, target) {
    if (!msg || typeof msg.type !== 'string') return;
    switch (msg.type) {
      case 'install':
        if (target.kind === 'remote' && (msg.scope === 'user' || msg.scope === 'project')) install(target, msg.scope);
        break;
      case 'packageForClaudeAi':
        packageForClaudeAi(target);
        break;
      case 'retry':
        if (target.kind === 'remote' && target.phase === 'error') reviewRemote(target);
        break;
      case 'openSkillMd': {
        const folder = target.kind === 'remote' ? target.folder : target.skill.folder;
        if (folder) openFile(path.join(folder, 'SKILL.md'));
        break;
      }
      case 'askAudit':
        if (target.review && !(target.audit && target.audit.loading)) {
          loadAudit(target);
          panel.update(target, stateFor(target));
        }
        break;
      case 'openAudit':
        if (target.audit && target.audit.page) vscode.env.openExternal(vscode.Uri.parse(target.audit.page));
        break;
      case 'openRepo':
        if (REPO_RE.test(target.source || '')) vscode.env.openExternal(vscode.Uri.parse('https://github.com/' + target.source));
        break;
      case 'reveal':
        if (target.kind === 'installed') vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(target.skill.file));
        break;
      case 'remove':
        if (target.kind === 'installed') remove(target.skill);
        break;
    }
  }

  // ---- Find Skills ------------------------------------------------------
  function find(initial) {
    const qp = vscode.window.createQuickPick();
    qp.title = 'Find Skills';
    qp.placeholder = 'Search skills.sh by what you want, for example: code review, testing, pdf';
    qp.matchOnDescription = true;
    const linkButton = { iconPath: new vscode.ThemeIcon('link-external'), tooltip: 'Open on skills.sh' };
    let timer;
    let controller;
    let seq = 0;

    const toItem = r => {
      const installed = tree.skills.filter(s => s.name === r.name);
      const bits = [formatInstalls(r.installs)];
      if (installed.length) bits.push('Installed');
      if (r.installs != null && r.installs < FEW_INSTALLS) bits.push('Few installs');
      return {
        label: r.name,
        description: r.source,
        detail: bits.filter(Boolean).join('  ·  '),
        iconPath: new vscode.ThemeIcon(installed.length ? 'check' : 'book'),
        alwaysShow: true,
        buttons: [linkButton],
        result: r
      };
    };
    const note = (label, detail) => [{ label, detail, alwaysShow: true }];

    const run = value => {
      clearTimeout(timer);
      if (controller) controller.abort();
      if (value.trim().length < 2) {
        qp.items = [];
        qp.busy = false;
        return;
      }
      qp.busy = true;
      timer = setTimeout(async () => {
        const mine = ++seq;
        controller = new AbortController();
        try {
          const results = await search(value, { signal: controller.signal });
          if (mine !== seq) return;
          tree.setResults(value.trim(), results);
          if (!results.length) {
            qp.items = note('No skills found', 'Try other words.');
          } else {
            const all = {
              label: '$(list-flat) Show ' + results.length + ' result' + (results.length === 1 ? '' : 's') + ' in the Skills view',
              detail: 'Browse them in the side bar; click one for details.',
              alwaysShow: true,
              showAll: true
            };
            qp.items = [all, { label: 'Skills', kind: vscode.QuickPickItemKind.Separator }, ...results.map(toItem)];
          }
        } catch (e) {
          if (e.name === 'AbortError' || mine !== seq) return;
          qp.items = note('$(error) Search failed', String(e.message || e) + '. Check your connection and try again.');
        } finally {
          if (mine === seq) qp.busy = false;
        }
      }, 300);
    };

    qp.onDidChangeValue(run);
    qp.onDidTriggerItemButton(e => {
      if (e.item.result) vscode.env.openExternal(vscode.Uri.parse(skillsShUrl(e.item.result.source, e.item.result.name)));
    });
    qp.onDidAccept(() => {
      const item = qp.selectedItems[0];
      if (!item || (!item.result && !item.showAll)) return;
      qp.hide();
      // Either way the list switches to these results, so they stay at hand.
      setMode('search');
      vscode.commands.executeCommand('skillsinator.installed.focus');
      if (item.result) showRemote(item.result);
    });
    qp.onDidHide(() => {
      clearTimeout(timer);
      if (controller) controller.abort();
      qp.dispose();
    });
    const start = typeof initial === 'string' && initial ? initial : tree.query;
    if (start) {
      qp.value = start;
      run(start);
    }
    qp.show();
  }

  // ---- What are you about to do? -----------------------------------------
  // Suggests from the installed skills, on this computer. It never turns on, installs or runs one, and it asks
  // skills.sh only when the user picks that line.

  // A skill's own words, as text only: one line, no invisible characters, and "$(name)" isn't an icon.
  const oneLine = text => String(text || '').replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  const plain = (text, max = 200) => {
    const line = oneLine(text);
    return (line.length > max ? line.slice(0, max).trimEnd() + '…' : line).replace(/\$\(/g, '\\$(');
  };

  function suggestSkills(initial) {
    const qp = vscode.window.createQuickPick();
    qp.title = 'What Are You About to Do?';
    qp.placeholder = 'For example: review a pull request, or merge two PDFs';
    const copyButton = { iconPath: new vscode.ThemeIcon('copy'), tooltip: 'Copy the name for the chat' };
    const heading = label => ({ label, kind: vscode.QuickPickItemKind.Separator });

    // Skills an agent could mix up. The list can change while this is open: other agents' skills arrive later.
    let known;
    let pairs = [];
    const alike = () => {
      if (known !== tree.skills) {
        known = tree.skills;
        pairs = lookalikes(known);
      }
      return pairs;
    };
    const twinsOf = name => alike().flatMap(p => (p.a.name === name ? [p.b.name] : p.b.name === name ? [p.a.name] : []));

    const toItem = ({ skill, words }) => {
      const twins = twinsOf(skill.name);
      return {
        label: plain(skill.name, 80),
        description: [plain(placeText(skill), 60), skill.manualOnly ? 'runs only when you type its name' : ''].filter(Boolean).join('  ·  '),
        detail: ['Matches: ' + words.map(w => plain(w, 40)).join(', '),
          twins.length ? '$(warning) Nearly the same description as ' + twins.map(n => plain(n, 80)).join(', ') : '',
          plain(skill.description)].filter(Boolean).join('  ·  '),
        iconPath: new vscode.ThemeIcon('book'),
        alwaysShow: true,
        buttons: [copyButton],
        skill
      };
    };
    const pairItem = ({ a, b }) => ({
      label: plain(a.name, 80) + ' and ' + plain(b.name, 80),
      detail: 'Choose to see both. An agent may pick either one for the same task.',
      iconPath: new vscode.ThemeIcon('warning'),
      alwaysShow: true,
      both: oneLine(a.name + ' ' + b.name)
    });
    // The typed words stay out of the label: VS Code moves labels that contain them to the top, where Enter would
    // send them to skills.sh unasked.
    const searchItem = task => ({
      label: 'Look in the public list',
      detail: 'Searches skills.sh for “' + plain(task, 60) + '”. Nothing installs without your OK.',
      iconPath: new vscode.ThemeIcon('search'),
      alwaysShow: true,
      search: task
    });

    const run = value => {
      const task = value.trim();
      if (task.length < 2) {
        qp.items = alike().length ? [heading('Installed skills with nearly the same description'), ...pairs.map(pairItem)] : [];
        return;
      }
      const found = suggest(task, tree.skills).map(toItem);
      const first = found[0] || { label: 'None of your installed skills seems to fit', detail: 'Try other words, or look in the public list.', alwaysShow: true };
      qp.items = found.length
        ? [heading('Installed skills that may fit, best first'), ...found, heading('None of these?'), searchItem(task)]
        : [first, searchItem(task)];
      // Enter is for the best fit, whatever order VS Code shows them in.
      qp.activeItems = [first];
    };

    qp.onDidChangeValue(run);
    qp.onDidTriggerItemButton(async e => {
      if (!e.item.skill) return;
      const name = oneLine(e.item.skill.name);
      await vscode.env.clipboard.writeText(name);
      vscode.window.showInformationMessage('Copied “' + name + '”. Paste it in the chat to ask for that skill.');
    });
    qp.onDidAccept(() => {
      const item = qp.selectedItems[0];
      if (!item) return;
      if (item.both) {
        qp.value = item.both;
        return run(item.both);
      }
      if (!item.skill && !item.search) return;
      qp.hide();
      if (item.skill) showInstalled(item.skill);
      else find(item.search);
    });
    qp.onDidHide(() => qp.dispose());
    const start = typeof initial === 'string' ? initial : '';
    if (start) qp.value = start;
    run(start);
    qp.show();
  }

  // ---- Commands ---------------------------------------------------------
  const skillOf = node => (node && node.skill) || undefined;
  const pickInstalled = async () => {
    const items = tree.skills.map(s => ({ label: s.name, description: placeText(s), detail: s.description, skill: s }));
    const pick = await vscode.window.showQuickPick(items, { title: 'Choose a skill', matchOnDetail: true });
    return pick && pick.skill;
  };
  // From the list: the clicked or selected skill. From the Command Palette:
  // ask which one. A group heading does nothing.
  const withSkill = fn => async node => {
    let skill = skillOf(node);
    if (!skill && !node) {
      const selected = view.visible ? view.selection[0] : undefined;
      skill = selected ? skillOf(selected) : await pickInstalled();
    }
    if (skill) return fn(skill);
  };

  context.subscriptions.push(
    register('skillsinator.find', find),
    register('skillsinator.suggest', suggestSkills),
    register('skillsinator.openMcpSettings', node => {
      const of = node && (node.server || node.note);
      if (of) return openFile(of.file);
    }),
    register('skillsinator.refresh', () => {
      tree.refresh();
      loadMcp();
      rerender();
      loadAgentListing();
    }),
    register('skillsinator.openSkill', withSkill(s => openFile(s.file))),
    register('skillsinator.details', withSkill(showInstalled)),
    register('skillsinator.reveal', withSkill(s => vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(s.file)))),
    register('skillsinator.remove', withSkill(remove)),
    register('skillsinator.showOutput', () => output.show(true)),
    register('skillsinator.showInstalled', () => setMode('installed')),
    register('skillsinator.showSearch', () => {
      setMode('search');
      if (!tree.results.length) find();
    }),
    register('skillsinator.openResult', node => {
      if (node && node.result) showRemote(node.result);
    }),
    // From a search result: download and review it first, as for Install.
    // From an installed skill: review the installed copy. Either way the
    // Details panel shows the review behind the confirmation.
    register('skillsinator.packageForClaudeAi', async node => {
      if (node && node.result) {
        await showRemote(node.result);
        const t = panel.target;
        if (t && t.kind === 'remote' && t.phase === 'ready') return packageForClaudeAi(t);
        return;
      }
      return withSkill(async skill => {
        showInstalled(skill);
        const t = panel.target;
        if (t && t.phase === 'ready') return packageForClaudeAi(t);
      })(node);
    }),
    register('skillsinator.openOnSkillsSh', node => {
      if (node && node.result) vscode.env.openExternal(vscode.Uri.parse(skillsShUrl(node.result.source, node.result.name)));
    })
  );

  // For tests.
  return { tree, panel, find, install, remove, packageForClaudeAi, showRemote, showInstalled, setMode };
}

function deactivate() {}

module.exports = { activate, deactivate };
