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

  // Lines that may try to steer the agent: where, the text, and why.
  function steering(r) {
    const box = el('div');
    box.append(el('p', { text: 'These lines match simple text patterns. Many are harmless, and a skill about security may quote an attack on purpose. Read each one and decide.' }));
    const row = s => el('li', null,
      el('span', { cls: 'mono', text: s.file + ':' + s.line + '  ' + s.text }),
      el('p', { text: s.reasons.join(' ') + (s.quoted ? ' It\'s in quotation marks here, so it may be an example.' : '') }));
    const rows = items => {
      const ul = el('ul', { cls: 'plain steering' });
      items.forEach(s => ul.append(row(s)));
      return ul;
    };
    box.append(rows(r.steering.slice(0, 6)));
    if (r.steering.length > 6) {
      const more = el('details');
      more.append(el('summary', { text: 'Show ' + (r.steering.length - 6) + ' more' }), rows(r.steering.slice(6)));
      box.append(more);
    }
    if (r.moreSteering) box.append(el('p', { text: 'There are more. Only the first ' + r.steering.length + ' are listed.' }));
    return box;
  }

  // skills.sh security audits: one row per provider; summary and categories
  // for the flagged ones.
  function audits(a) {
    const box = el('section');
    box.append(el('h2', { text: 'Security audits' }));
    if (a.loading) {
      box.append(el('p', { cls: 'muted', text: 'Asking skills.sh for its security audits…' }));
      return box;
    }
    if (!a.found) {
      box.append(el('p', { cls: a.error ? 'muted' : '', text: a.error || a.note }));
    } else {
      const ul = el('ul', { cls: 'findings' });
      for (const x of a.audits) {
        const words = [x.status || 'no status'];
        if (x.risk) words.push(x.risk.toLowerCase() + ' risk');
        let detail;
        if (x.flagged) {
          detail = el('div');
          if (x.summary) detail.append(el('p', { text: x.summary }));
          if (x.categories.length) detail.append(el('p', { text: 'Concerns: ' + x.categories.join(', ') }));
        }
        ul.append(finding(x.flagged ? 'warn' : 'ok', x.provider + ': ' + words.join(', '), detail));
      }
      box.append(ul);
      box.append(el('p', { cls: 'muted', text: a.flagged.length
        ? 'Flagged by ' + a.flagged.join(', ') + '. Read the details before installing.'
        : 'None of these audits flag it.' }));
    }
    if (a.page) {
      const actions = el('div', { cls: 'actions small' });
      actions.append(button('Open on skills.sh', 'openAudit'));
      box.append(actions);
    }
    return box;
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
      ul.append(r.steering.length
        ? finding('warn', 'Possible attempts to steer the agent (' + r.steering.length + (r.moreSteering ? '+' : '') + (r.steering.length === 1 ? ' line)' : ' lines)'), steering(r))
        : finding('info', 'No lines matched the patterns for steering the agent',
          el('p', { text: 'Only a few known patterns are checked, so this doesn\'t mean the skill is safe.' })));
      if (r.unread.length) ul.append(finding('warn', 'Too big to check (' + r.unread.length + ')', list(r.unread, 6)));
      if (r.symlinks.length) ul.append(finding('warn', 'Has links to other files', list(r.symlinks, 6)));
      app.append(ul);

      const files = el('details');
      files.append(el('summary', { text: r.files.length + (r.truncated ? '+' : '') + ' files, ' + r.sizeText }));
      files.append(list(r.files.map(f => f.path), 200));
      app.append(files);
      if (s.reviewNote) app.append(el('p', { cls: 'muted', text: s.reviewNote }));
    }
    if (s.audit) app.append(audits(s.audit));

    if (s.phase === 'working') {
      app.append(el('p', { cls: 'status', text: s.working }));
      app.append(el('div', { cls: 'progress', attrs: { role: 'progressbar', 'aria-label': s.working } }));
      return;
    }

    const actions = el('div', { cls: 'actions' });
    if (s.canInstallUser) actions.append(button('Install for all projects', 'install', 'primary', { scope: 'user' }));
    if (s.canInstallProject) actions.append(button('Install for ' + s.projectName + ' only', 'install', s.canInstallUser ? 'secondary' : 'primary', { scope: 'project' }));
    if (s.canPackage) actions.append(button('Package for claude.ai', 'packageForClaudeAi'));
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
