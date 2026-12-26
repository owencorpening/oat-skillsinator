// Watches a file or folder that may not be there yet. VS Code can't: a watcher on a missing folder never says anything,
// not even once the folder is made. And when a folder is deleted or moved in, VS Code tells of the folder only, not of
// what is in it, so a watcher for SKILL.md alone misses that.

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

// Calls changed() when target comes, changes or goes. For a folder, inside(uri, gone) says which changes in it count.
// check() looks whether the watchers still fit what is there: VS Code misses what happens in its first seconds.
function follow(target, changed, inside) {
  let watchers = [];
  let fits = '';
  const add = (dir, pattern, hear) => {
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), pattern));
    watchers.push(w);
    hear(w);
  };
  const stop = () => {
    watchers.forEach(w => w.dispose());
    watchers = [];
  };
  // The nearest folder that is there, the next name on the way to target, and whether target is there.
  function look() {
    let dir = path.dirname(target);
    let name = path.basename(target);
    while (!fs.existsSync(dir) && path.dirname(dir) !== dir) {
      name = path.basename(dir);
      dir = path.dirname(dir);
    }
    return { dir, name, there: fs.existsSync(target) };
  }
  function start() {
    const now = look();
    const { dir, name, there } = now;
    fits = JSON.stringify(now);
    add(dir, name, w => {
      w.onDidCreate(again);
      w.onDidDelete(again);
      if (!inside) w.onDidChange(changed);
    });
    if (!inside || !there) return;
    add(target, '**', w => {
      const hear = gone => uri => { if (inside(uri, gone)) changed(); };
      w.onDidCreate(hear(false));
      w.onDidChange(hear(false));
      w.onDidDelete(hear(true));
    });
  }
  function again() {
    stop();
    start();
    changed();
  }
  function check() {
    if (fits === JSON.stringify(look())) return;
    stop();
    start();
  }
  start();
  return { check, dispose: stop };
}

module.exports = { follow };
