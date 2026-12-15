// Details panel page. Builds everything with textContent; never innerHTML.
(function () {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');

  function el(tag, opts, ...children) {
    const e = document.createElement(tag);
    if (opts) {
      if (opts.text != null) e.textContent = String(opts.text);
      if (opts.cls) e.className = opts.cls;
      if (opts.attrs) for (const [k, v] of Object.entries(opts.attrs)) e.setAttribute(k, v);
    }
    for (const c of children) if (c) e.append(c);
    return e;
  }

  function button(label, action, kind, extra) {
    const b = el('button', { text: label, cls: kind === 'primary' ? 'primary' : kind === 'danger' ? 'secondary danger' : 'secondary' });
    b.addEventListener('click', () => {
      vscode.postMessage(Object.assign({ type: action }, extra || {}));
    });
    return b;
  }

  // One row in the review list: an icon word for screen readers and a line.
  function finding(level, title, detail) {
    const li = el('li', { cls: 'finding ' + level });
    li.append(el('span', { cls: 'mark', text: level === 'warn' ? '!' : level === 'ok' ? '✓' : 'i', attrs: { 'aria-hidden': 'true' } }));
    const body = el('div', { cls: 'finding-body' });
    body.append(el('span', { cls: 'sr-only', text: level === 'warn' ? 'Check: ' : level === 'ok' ? 'OK: ' : 'Note: ' }));
    body.append(el('strong', { text: title }));
    if (detail) body.append(detail);
    li.append(body);
    return li;
  }

  function list(items, max) {
    const ul = el('ul', { cls: 'plain' });
    items.slice(0, max).forEach(t => ul.append(el('li', { text: t, cls: 'mono' })));
    if (items.length > max) ul.append(el('li', { text: 'and ' + (items.length - max) + ' more', cls: 'muted' }));
    return ul;
  }

  function render(s) {
    app.replaceChildren();
    app.setAttribute('aria-busy', s.phase === 'reviewing' || s.phase === 'working' ? 'true' : 'false');

    const header = el('header');
    header.append(el('h1', { text: s.name }));
    const meta = el('p', { cls: 'meta' });
    const bits = [];
    if (s.source) bits.push(s.source);
    if (s.installsText) bits.push(s.installsText);
    meta.textContent = bits.join(' · ');
    header.append(meta);
    const badges = el('p', { cls: 'badges' });
    for (const b of s.installedIn || []) badges.append(el('span', { cls: 'badge ok', text: 'Installed: ' + b }));
    if (s.fewInstalls) badges.append(el('span', { cls: 'badge warn', text: 'Few installs' }));
    if (badges.childNodes.length) header.append(badges);
    app.append(header);

    if (s.phase === 'reviewing') {
      app.append(el('p', { cls: 'status', text: 'Downloading the skill to review its files. Nothing from it runs.' }));
      app.append(el('div', { cls: 'progress', attrs: { role: 'progressbar', 'aria-label': 'Reviewing' } }));
      return;
    }
    if (s.phase === 'error') {
      app.append(el('p', { cls: 'error', text: s.error, attrs: { role: 'alert' } }));
      const actions = el('div', { cls: 'actions' });
      if (s.canRetry) actions.append(button('Try again', 'retry', 'primary'));
      if (s.source) actions.append(button('View on GitHub', 'openRepo'));
      app.append(actions);
      return;
    }

    const r = s.review;
    if (r) {
      app.append(el('h2', { text: 'What it does' }));
      app.append(el('p', { cls: 'description', text: r.description || 'The skill gives no description.' }));

      app.append(el('h2', { text: 'Review' }));
      const ul = el('ul', { cls: 'findings' });
      ul.append(finding('info', r.manualOnly ? 'Runs only when you type /' + r.name : 'Claude can start it on its own',
        el('p', { text: r.manualOnly ? 'It never starts by itself.' : 'Claude loads it whenever a request looks like a match.' })));
      ul.append(r.codeFiles.length
        ? finding('warn', 'Has files that can run code (' + r.codeFiles.length + ')', list(r.codeFiles, 8))
        : finding('ok', 'No scripts or programs'));
      ul.append(r.downloads.length
        ? finding('warn', 'Mentions downloads or installs', list(r.downloads.map(d => d.file + ':' + d.line + '  ' + d.text), 6))
        : finding('ok', 'No downloads or installs mentioned'));
      ul.append(r.hooks.length
        ? finding('warn', 'Mentions hooks', list(r.hooks, 6))
        : finding('ok', 'No hooks'));
      if (r.symlinks.length) ul.append(finding('warn', 'Has links to other files', list(r.symlinks, 6)));
      app.append(ul);

      const files = el('details');
      files.append(el('summary', { text: r.files.length + (r.truncated ? '+' : '') + ' files, ' + r.sizeText }));
      files.append(list(r.files.map(f => f.path), 200));
      app.append(files);
      if (s.reviewNote) app.append(el('p', { cls: 'muted', text: s.reviewNote }));
    }

    if (s.phase === 'working') {
      app.append(el('p', { cls: 'status', text: s.working }));
      app.append(el('div', { cls: 'progress', attrs: { role: 'progressbar', 'aria-label': s.working } }));
      return;
    }

    const actions = el('div', { cls: 'actions' });
    if (s.canInstallUser) actions.append(button('Install for all projects', 'install', 'primary', { scope: 'user' }));
    if (s.canInstallProject) actions.append(button('Install for this project', 'install', s.canInstallUser ? 'secondary' : 'primary', { scope: 'project' }));
    if (r) actions.append(button('Open SKILL.md', 'openSkillMd'));
    if (s.installedFolder) actions.append(button('Reveal folder', 'reveal'));
    if (s.source) actions.append(button('View on GitHub', 'openRepo'));
    if (s.canRemove) actions.append(button('Remove…', 'remove', 'danger'));
    app.append(actions);
    if (s.note) app.append(el('p', { cls: 'muted', text: s.note }));
  }

  window.addEventListener('message', e => {
    if (e.data && e.data.type === 'state') render(e.data.state);
  });
  vscode.postMessage({ type: 'ready' });
})();
