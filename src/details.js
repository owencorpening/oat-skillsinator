// The Details panel: reviews one skill and offers to install, open or remove
// it. One panel, reused. The page gets data by message and builds every
// element with textContent, so nothing from a skill is ever parsed as HTML.

const vscode = require('vscode');
const crypto = require('crypto');

function nonce() {
  return crypto.randomBytes(16).toString('base64');
}

function html(webview, mediaUri) {
  const n = nonce();
  const css = webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'details.css'));
  const js = webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'details.js'));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${n}'; img-src ${webview.cspSource};">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}">
<title>Skill details</title>
</head>
<body>
<main id="app" aria-live="polite" aria-busy="true"><p class="muted">Loading…</p></main>
<script nonce="${n}" src="${js}"></script>
</body>
</html>`;
}

class DetailsPanel {
  constructor(extensionUri, handlers) {
    this.mediaUri = vscode.Uri.joinPath(extensionUri, 'media');
    this.handlers = handlers; // { onMessage(msg, target), onDispose(target) }
    this.panel = undefined;
    this.target = undefined;
    this.last = undefined;
  }

  // Show the panel for a target; returns the target object to update later.
  show(target, title) {
    if (this.target && this.handlers.onDispose) this.handlers.onDispose(this.target);
    this.target = target;
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel('skillsinator.details', title, vscode.ViewColumn.Active, {
        enableScripts: true,
        localResourceRoots: [this.mediaUri],
        retainContextWhenHidden: false
      });
      // Pictures: a ThemeIcon here is an empty gap in older VS Code versions.
      const icon = name => vscode.Uri.joinPath(this.mediaUri, name);
      this.panel.iconPath = { light: icon('skills-light.svg'), dark: icon('skills-dark.svg') };
      this.panel.webview.html = html(this.panel.webview, this.mediaUri);
      this.panel.webview.onDidReceiveMessage(msg => {
        // The page asks for the current state when it (re)loads.
        if (msg && msg.type === 'ready') {
          if (this.last) this.panel.webview.postMessage(this.last);
          return;
        }
        if (this.target) this.handlers.onMessage(msg, this.target);
      });
      this.panel.onDidDispose(() => {
        if (this.target && this.handlers.onDispose) this.handlers.onDispose(this.target);
        this.panel = undefined;
        this.target = undefined;
        this.last = undefined;
      });
    } else {
      this.panel.title = title;
      this.panel.reveal(undefined, false);
    }
    return target;
  }

  // Send the page its state, if `target` is still the one shown.
  update(target, state) {
    if (!this.panel || this.target !== target) return;
    this.last = { type: 'state', state };
    this.panel.webview.postMessage(this.last);
  }

  isShowing(target) {
    return !!this.panel && this.target === target;
  }
}

module.exports = { DetailsPanel, html };
