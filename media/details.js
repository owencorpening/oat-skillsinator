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
    b.dataset.action = action + (extra && extra.scope ? ' ' + extra.scope : '');
    b.addEventListener('click', () => {
      vscode.postMessage(Object.assign({ type: action }, extra || {}));
    });
    return b;
  }

  // How each kind of line is marked, and read out by a screen reader. Nothing
  // found is not a tick: the summary never says a skill is good.
  const STATES = {
    found: ['!', 'To look at: '],
    none: ['–', 'Nothing found: '],
    fact: ['i', 'Fact: '],
    unknown: ['?', ''],
    waiting: ['…', '']
  };

  // The lines opened by the reader stay open when the page is drawn again,
  // which happens when the audits arrive.
  let openLines = new Set();
  let shownSkill = '';

  function summaryLine(l, r) {
    const [mark, spoken] = STATES[l.state];
    const d = el('details', { cls: 'line ' + l.state, attrs: { 'data-key': l.key } });
    const title = el('span', { cls: 'line-title' }, el('span', { cls: 'sr-only', text: spoken }), document.createTextNode(l.title));
    d.append(el('summary', null, el('span', { cls: 'mark', text: mark, attrs: { 'aria-hidden': 'true' } }), title));
    const body = el('div', { cls: 'line-body' });
    for (const w of l.why) body.append(el('p', { text: w }));
    if (l.steering) body.append(steering(r));
    if (l.items && l.items.length) body.append(list(l.items, 20));
    for (const row of l.rows || []) {
      body.append(el('p', { cls: 'row', text: row.title }));
      for (const t of row.text) body.append(el('p', { cls: 'row-text', text: t }));
    }
    if (l.page || l.canAsk) {
      const actions = el('div', { cls: 'actions small' });
      if (l.canAsk) actions.append(button('Ask skills.sh', 'askAudit'));
      if (l.page) actions.append(button('Open on skills.sh', 'openAudit'));
      body.append(actions);
    }
    d.append(body);
    d.open = openLines.has(l.key);
    d.addEventListener('toggle', () => {
      if (!d.isConnected) return;
      if (d.open) openLines.add(l.key);
      else openLines.delete(l.key);
    });
    return d;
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

  // Drawing again would drop keyboard focus from the button it is on. While it
  // works there is no button; the focus goes back when there is one again.
  let lastButton = '';
  function render(s) {
    const at = document.activeElement;
    if (at && at.dataset.action) lastButton = at.dataset.action;
    else if (at && at !== document.body) lastButton = '';
    draw(s);
    const now = document.activeElement;
    if (!lastButton || (now && now !== document.body)) return;
    const again = app.querySelector('button[data-action="' + lastButton + '"]');
    if (again) again.focus();
  }

  function draw(s) {
    const skill = JSON.stringify([s.name, s.source, s.installedFolder]);
    if (skill !== shownSkill && s.phase !== 'reviewing') {
      openLines = new Set();
      shownSkill = skill;
    }
    // Drawing again would drop keyboard focus from the line being read.
    const line = document.activeElement && document.activeElement.closest && document.activeElement.closest('details.line');
    const focused = line && line.dataset.key;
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
    if (s.fewInstalls) badges.append(el('span', { cls: 'badge', text: 'Few installs' }));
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

      app.append(el('h2', { text: 'Summary' }));
      app.append(el('p', { cls: 'headline', text: s.summary.headline }));
      const lines = el('div', { cls: 'lines' });
      for (const l of s.summary.lines) lines.append(summaryLine(l, r));
      app.append(lines);
      app.append(el('p', { cls: 'muted limits', text: s.summary.limits }));

      const files = el('details');
      files.append(el('summary', { text: r.files.length + (r.truncated ? '+' : '') + (r.files.length === 1 && !r.truncated ? ' file, ' : ' files, ') + r.sizeText }));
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
    if (s.canInstallProject) actions.append(button('Install for ' + s.projectName + ' only', 'install', s.canInstallUser ? 'secondary' : 'primary', { scope: 'project' }));
    if (s.canPackage) actions.append(button('Package for claude.ai', 'packageForClaudeAi'));
    if (r) actions.append(button('Open SKILL.md', 'openSkillMd'));
    if (s.installedFolder) actions.append(button('Reveal folder', 'reveal'));
    if (s.source) actions.append(button('View on GitHub', 'openRepo'));
    if (s.canRemove) actions.append(button('Remove…', 'remove', 'danger'));
    app.append(actions);
    if (s.note) app.append(el('p', { cls: 'muted', text: s.note }));
    if (focused) {
      const again = app.querySelector('details.line[data-key="' + focused + '"] > summary');
      if (again) again.focus();
    }
  }

  window.addEventListener('message', e => {
    if (e.data && e.data.type === 'state') render(e.data.state);
  });
  vscode.postMessage({ type: 'ready' });
})();
