// Shows what lint.js finds in VS Code: underlines and the Problems panel while
// a SKILL.md is open, and a command for a whole folder. It never changes a
// file, runs anything or sends anything.

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { DOCS, findSkillFiles, lintFile, lintSkill } = require('./lint');

const DELAY_MS = 300;

const isSkill = doc => doc.uri.scheme === 'file' && path.basename(doc.uri.fsPath) === 'SKILL.md';
const isOn = () => vscode.workspace.getConfiguration('skillsinator').get('checkSkills') !== false;
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

function toDiagnostic(found) {
  const { Error: error, Warning, Information } = vscode.DiagnosticSeverity;
  const severity = found.kind === 'spec' ? error : found.rule === 'link-missing' ? Warning : Information;
  const d = new vscode.Diagnostic(new vscode.Range(found.line, found.start, found.line, found.end), found.message, severity);
  d.source = found.kind === 'spec' ? 'skill spec' : 'skill advice';
  // The rule's name, which opens its explanation.
  d.code = { value: found.rule, target: vscode.Uri.parse(DOCS + '#' + found.rule) };
  return d;
}

function startSkillChecks(context, { folderOfNode, log }) {
  const problems = vscode.languages.createDiagnosticCollection('skillsinator');
  const timers = new Map();
  // Files the command checked: they keep their problems when closed.
  const checked = new Set();

  function show(uri, found) {
    problems.set(uri, found.map(toDiagnostic));
  }
  function checkDocument(doc) {
    if (isSkill(doc) && isOn()) show(doc.uri, lintSkill(doc.getText(), { folder: path.dirname(doc.uri.fsPath) }));
  }
  function stopTimer(key) {
    clearTimeout(timers.get(key));
    timers.delete(key);
  }
  function checkSoon(doc) {
    const key = doc.uri.toString();
    stopTimer(key);
    timers.set(key, setTimeout(() => {
      timers.delete(key);
      checkDocument(doc);
    }, DELAY_MS));
  }
  const checkOpen = () => vscode.workspace.textDocuments.forEach(checkDocument);

  // Which folder to check: the one clicked, else one the user picks.
  async function pickFolder(target) {
    const node = folderOfNode(target);
    if (node) return node;
    if (target && target.fsPath) return path.basename(target.fsPath) === 'SKILL.md' ? path.dirname(target.fsPath) : target.fsPath;
    const editor = vscode.window.activeTextEditor;
    const open = vscode.workspace.workspaceFolders;
    const start = editor && isSkill(editor.document) ? path.dirname(editor.document.uri.fsPath)
      : open && open.length && open[0].uri.scheme === 'file' ? open[0].uri.fsPath : undefined;
    const picked = await vscode.window.showOpenDialog({
      title: 'Choose a skill, or a folder of skills, to check',
      openLabel: 'Check This Folder',
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      defaultUri: start ? vscode.Uri.file(start) : undefined
    });
    return picked && picked[0] && picked[0].fsPath;
  }

  async function checkFolder(target) {
    const folder = await pickFolder(target);
    if (!folder) return;
    const files = findSkillFiles(folder);
    if (!files.length) {
      const lower = fs.existsSync(path.join(folder, 'skill.md'));
      vscode.window.showWarningMessage(lower
        ? `The file in "${path.basename(folder)}" is called skill.md. Rename it to SKILL.md, in capitals, so agents find it.`
        : `There is no SKILL.md in "${path.basename(folder)}". Every skill needs one.`);
      return;
    }
    let errors = 0;
    let advice = 0;
    let withProblems = 0;
    let unread = 0;
    for (const file of files) {
      const uri = vscode.Uri.file(file);
      // What is being typed counts, not what was last saved.
      const doc = vscode.workspace.textDocuments.find(d => isSkill(d) && d.uri.fsPath === file);
      let found;
      try {
        found = doc ? lintSkill(doc.getText(), { folder: path.dirname(file) }) : lintFile(file);
      } catch (e) {
        unread++;
        log(`Couldn't check ${file}: ${e.message}`);
        continue;
      }
      checked.add(uri.toString());
      show(uri, found);
      const bad = found.filter(f => f.kind === 'spec').length;
      errors += bad;
      advice += found.length - bad;
      if (found.length) withProblems++;
    }
    const skipped = unread ? ` ${plural(unread, 'file')} couldn't be read (see Skills: Show Output).` : '';
    const read = files.length - unread;
    if (!errors && !advice) {
      vscode.window.showInformationMessage(`Checked ${plural(read, 'skill')}: no problems found.${skipped}`);
      return;
    }
    const button = 'Show Problems';
    const pick = await vscode.window.showInformationMessage(
      `Checked ${plural(read, 'skill')}. ${withProblems} ${withProblems === 1 ? 'has' : 'have'} something to look at: ${plural(errors, 'error')} against the specification, ${advice} of advice.${skipped}`, button);
    if (pick === button) vscode.commands.executeCommand('workbench.actions.view.problems');
  }

  // A deleted skill takes its problems with it.
  const watcher = vscode.workspace.onDidDeleteFiles(e => {
    for (const uri of e.files) {
      const gone = uri.fsPath;
      const old = [];
      problems.forEach(u => { if (u.fsPath === gone || u.fsPath.startsWith(gone + path.sep)) old.push(u); });
      old.forEach(u => { problems.delete(u); checked.delete(u.toString()); });
    }
  });

  context.subscriptions.push(
    problems,
    watcher,
    { dispose: () => [...timers.keys()].forEach(stopTimer) },
    vscode.workspace.onDidOpenTextDocument(checkDocument),
    vscode.workspace.onDidChangeTextDocument(e => { if (isSkill(e.document)) checkSoon(e.document); }),
    // A save may come with new files beside it, so links are looked at again.
    vscode.workspace.onDidSaveTextDocument(checkDocument),
    vscode.workspace.onDidCloseTextDocument(doc => {
      const key = doc.uri.toString();
      stopTimer(key);
      if (!isSkill(doc)) return;
      if (!checked.has(key)) return problems.delete(doc.uri);
      // Unsaved changes went with the editor.
      try {
        show(doc.uri, lintFile(doc.uri.fsPath));
      } catch {
        problems.delete(doc.uri);
      }
    }),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration('skillsinator.checkSkills')) return;
      if (isOn()) return checkOpen();
      problems.clear();
      checked.clear();
    }),
    vscode.commands.registerCommand('skillsinator.check', checkFolder)
  );
  checkOpen();
}

module.exports = { startSkillChecks };
