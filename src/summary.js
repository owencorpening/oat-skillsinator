// The summary in Details: what was checked in a skill, what was found, and
// what isn't known. Facts only: there is no score (docs/skill-summary.md says
// why). A fact that is missing is "not known", never good or bad.
// Reads files and nothing else; it runs nothing and asks no server.

const fs = require('fs');
const path = require('path');
const { lintSkill, findSkillFiles } = require('./lint');
const { visible } = require('./steering');
const { formatInstalls } = require('./search');

const MAX_READ = 2 * 1024 * 1024;
const LICENCE_FILE = /^(licen[cs]e|copying|unlicense)([-_.].*)?$/i;

// Licences recognised by their own first words. Any other text is only named
// as a file: guessing would be worse than saying so.
const LICENCES = [
  ['Apache 2.0', /Apache License\s+Version 2\.0/i],
  ['AGPL', /GNU AFFERO GENERAL PUBLIC LICENSE/i],
  ['LGPL', /GNU LESSER GENERAL PUBLIC LICENSE/i],
  ['GPL', /GNU GENERAL PUBLIC LICENSE/i],
  ['MPL 2.0', /Mozilla Public License,? (Version |v\.? ?)2\.0/i],
  ['CC BY-NC-SA', /Attribution-NonCommercial-ShareAlike/i],
  ['CC BY-NC', /Attribution-NonCommercial/i],
  ['CC BY-SA', /Attribution-ShareAlike/i],
  ['CC BY', /Creative Commons Attribution|Attribution 4\.0 International/i],
  ['CC0', /CC0 1\.0 Universal/i],
  ['The Unlicense', /This is free and unencumbered software released into the public domain/i],
  ['MIT', /Permission is hereby granted, free of charge, to any person obtaining a copy/i],
  ['BSD', /Redistribution and use in source and binary forms/i],
  ['ISC', /Permission to use, copy, modify, and\/or distribute this software/i]
];

const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const oneLine = (s, max = 200) => visible(String(s == null ? '' : s)).replace(/\s+/g, ' ').trim().slice(0, max);

function inside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

// Only plain files: a link in a download could point at anything.
function readStart(file, max) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(max);
    return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, max, 0));
  } finally {
    fs.closeSync(fd);
  }
}

function licenceIn(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return undefined;
  }
  const files = entries.filter(e => e.isFile() && LICENCE_FILE.test(e.name)).map(e => e.name).sort();
  if (!files.length) return undefined;
  const names = [];
  for (const f of files.slice(0, 5)) {
    let text = '';
    try {
      text = readStart(path.join(dir, f), 4000);
    } catch {
      // named, not read
    }
    const known = LICENCES.find(([, re]) => re.test(text));
    if (known && !names.includes(known[0])) names.push(known[0]);
  }
  return { files, names };
}

// The licence named in the skill's own frontmatter, a licence file beside it,
// or, in a downloaded repository, the nearest one above it.
function findLicence(folder, repoDir, stated) {
  const found = { stated: oneLine(stated, 120) };
  for (let dir = folder; ; dir = path.dirname(dir)) {
    const l = licenceIn(dir);
    if (l) return Object.assign(found, l, { where: dir === folder ? 'skill' : dir === repoDir ? 'repo' : 'parent' });
    if (!repoDir || dir === repoDir || !inside(repoDir, dir)) return found;
  }
}

// The facts that need the disk, read once per review.
// repoDir: the downloaded repository, or undefined for an installed copy.
function readFacts(folder, repoDir) {
  const facts = { lint: undefined, links: undefined, licence: undefined, skillsInRepo: undefined };
  const file = path.join(folder, 'SKILL.md');
  let stated;
  try {
    if (fs.statSync(file).size <= MAX_READ) {
      const text = fs.readFileSync(file, 'utf8');
      const m = /^license:[ \t]*(.+)$/m.exec((/^\ufeff?---\r?\n([\s\S]*?)\r?\n---/.exec(text) || [])[1] || '');
      stated = m && m[1].trim().replace(/^(["'])(.*)\1$/, '$2');
      facts.lint = [];
      facts.links = { outside: [], missing: [] };
      const found = lintSkill(text, {
        folder,
        // Installing copies only the skill's folder, so a file elsewhere in
        // the repository won't be there.
        exists: p => (!repoDir || inside(folder, p)) && fs.existsSync(p)
      });
      for (const f of found) {
        if (f.rule === 'link-missing') {
          const outside = repoDir && fs.existsSync(path.resolve(folder, f.file));
          const list = facts.links[outside ? 'outside' : 'missing'];
          const name = oneLine(f.file);
          if (!list.some(l => l.file === name)) list.push({ file: name, line: f.line + 1 });
        } else if (f.rule === 'name-folder' && repoDir) {
          // The skills CLI names the installed folder after the skill.
        } else facts.lint.push({ rule: f.rule, kind: f.kind, line: f.line + 1 });
      }
    }
  } catch {
    // left as not known
  }
  facts.licence = findLicence(folder, repoDir, stated);
  if (repoDir) facts.skillsInRepo = findSkillFiles(repoDir).length;
  return facts;
}

function day(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

// One line of the summary.
// state: 'found' (something to look at), 'none' (checked, nothing found),
//        'fact' (neither good nor bad), 'unknown', 'waiting'.
function line(key, state, title, why, more = {}) {
  return Object.assign({ key, state, title, why: [].concat(why).filter(Boolean) }, more);
}

// The skill checks speak to a skill's author ("Rename one of them"). Here the
// reader is deciding about somebody else's skill, so each rule says what it
// means for them.
const FOR_READER = {
  'frontmatter-missing': 'The header with its name and description is missing, so an agent may not load it.',
  'frontmatter-unclosed': 'The header has no end, so an agent may not load it.',
  'frontmatter-yaml': 'The header can\'t be read, so an agent may not know when to use it.',
  'name-missing': 'It has no name.',
  'name-length': 'The name is longer than allowed, so an agent may refuse it.',
  'name-characters': 'The name has characters that aren\'t allowed, so an agent may refuse it.',
  'name-hyphens': 'The name has a hyphen where none is allowed, so an agent may refuse it.',
  'name-folder': 'Its name isn\'t the name of its folder, so an agent may show or refuse it under either.',
  'name-reserved': 'The name has "claude" or "anthropic" in it, so claude.ai may refuse it as an upload.',
  'description-missing': 'It has no description, so an agent can\'t tell when to use it.',
  'description-length': 'The description is longer than allowed, so it may be cut short or refused.',
  'description-when': 'The description may not say when to use it, so an agent may not start it on its own.',
  'description-tags': 'The description has XML tags, so claude.ai may refuse it as an upload.',
  'compatibility-length': 'The compatibility text is empty or longer than allowed.',
  'body-length': 'SKILL.md is long. All of it is loaded each time the skill is used.'
};

function checksLine(lint) {
  if (!lint) return line('checks', 'unknown', 'Skill format: not known', 'SKILL.md couldn\'t be read, or is over 2 MB.');
  const spec = lint.filter(f => f.kind === 'spec').length;
  const advice = lint.length - spec;
  const scope = 'Compares SKILL.md with the Agent Skills specification and Claude\'s advice for authors. It says whether the file is well formed, not whether the skill does its job well.';
  if (!lint.length) return line('checks', 'none', 'Skill format: no problems found', scope);
  return line('checks', spec ? 'found' : 'fact',
    'Skill format: ' + [spec && plural(spec, 'problem'), advice && plural(advice, 'smaller point')].filter(Boolean).join(', '), scope,
    { items: lint.map(f => 'SKILL.md:' + f.line + '  ' + FOR_READER[f.rule]) });
}

// Files SKILL.md links to that won't be there when an agent looks.
function linksLine(links) {
  if (!links || !(links.outside.length + links.missing.length)) return undefined;
  const { outside, missing } = links;
  const title = outside.length && missing.length ? 'Links to files that won\'t be there (' + (outside.length + missing.length) + ')'
    : outside.length ? 'Links to files outside its folder (' + outside.length + ')'
      : 'Links to files that don\'t exist (' + missing.length + ')';
  return line('links', 'found', title, [
    outside.length ? 'Installing copies only this skill\'s folder. Files that belong to another skill are there only if you install that one too; anything else won\'t be.' : '',
    missing.length ? 'The skill may still work, but the agent can\'t read what isn\'t there.' : ''
  ], { items: outside.concat(missing).map(l => 'SKILL.md:' + l.line + '  ' + l.file) });
}

function auditLine(audit, source, installed, changed) {
  if (audit && audit.loading) return line('audits', 'waiting', 'Security audits: asking skills.sh…', 'The rest of this summary doesn\'t wait for it.');
  if (!audit) {
    return line('audits', 'unknown', 'Security audits: not known', !source
      ? 'No GitHub source is recorded for this skill, so there is nothing to look up.'
      : installed ? 'Not looked up. For an installed skill, skills.sh is only asked when you say so.' : 'Not looked up.',
    { canAsk: !!source && installed });
  }
  if (!audit.found) return line('audits', 'unknown', 'Security audits: not known', audit.error || audit.note, { canAsk: !!audit.error && !!source });
  const flagged = audit.audits.filter(a => a.flagged);
  const rows = audit.audits.map(a => ({
    title: a.provider + ': ' + [a.status || 'no status', a.risk && 'risk ' + a.risk.toLowerCase()].filter(Boolean).join(', ') + (a.auditedAt ? ', ' + a.auditedAt : ''),
    text: a.flagged ? [a.summary, a.categories.length ? 'Concerns: ' + a.categories.join(', ') : ''].filter(Boolean) : []
  }));
  const dates = audit.audits.map(a => day(a.auditedAt)).filter(Boolean).sort();
  const older = changed && dates.length && dates[0] < changed;
  return line('audits', flagged.length ? 'found' : 'none',
    flagged.length
      ? 'Security audits: flagged by ' + flagged.map(a => a.provider).join(', ')
      : 'Security audits: ' + plural(audit.audits.length, 'audit') + ', none flagged it',
    ['Published by skills.sh. Automatic audits raise false alarms and miss things.',
      older ? 'The repository has changed since the oldest of these, so they may be about an earlier version.' : ''],
    { rows, page: !!audit.page });
}

function licenceLine(l, installed) {
  if (!l) return line('licence', 'unknown', 'Licence: not known', 'The files couldn\'t be read.');
  const says = l.stated ? 'SKILL.md says: ' + l.stated : '';
  if (l.files) {
    const place = { skill: 'in the skill\'s folder', repo: 'at the top of the repository', parent: 'in a folder above the skill' }[l.where];
    return line('licence', 'fact', 'Licence: ' + (l.names.length ? l.names.join(', ') : l.stated || 'a file this doesn\'t recognise'),
      [says, 'From ' + l.files.map(f => oneLine(f, 80)).join(', ') + ' ' + place + '.', l.names.length ? 'Recognised by its wording. Read the file for the terms.' : '']);
  }
  if (l.stated) return line('licence', 'fact', 'Licence: ' + l.stated, 'That is what SKILL.md says. There is no licence file with it.');
  return installed
    ? line('licence', 'unknown', 'Licence: not known', 'There is none in the installed copy. The repository it came from may have one.')
    : line('licence', 'fact', 'No licence found', 'There is no licence file in the skill\'s folder or above it in the repository, and SKILL.md doesn\'t name one. The README may. Without a licence, you have no stated permission to copy or change it.');
}

function changedLine({ changed, installed, installedOn, skillsInRepo, source }) {
  if (installed) {
    return line('changed', 'unknown', 'Last changed: not known',
      ['An installed copy doesn\'t say when its author last changed it.', installedOn ? 'You installed or updated it on ' + installedOn + '.' : '']);
  }
  if (!changed) return line('changed', 'unknown', 'Last changed: not known', 'The download didn\'t give a date.');
  return line('changed', 'fact', 'Repository last changed ' + changed, [
    'That is the newest change to anything in ' + source + (skillsInRepo > 1 ? ', which has ' + skillsInRepo + ' skills' : '') + '. This skill is at least that old, and may be much older.',
    'A skill that hasn\'t changed for a long time may be finished or abandoned; the date can\'t say which.'
  ]);
}

// facts: from readFacts. Returns { lines, headline, limits }.
function summarize({ review: r, facts, audit, installs = null, source = '', installed = false, changed = '', installedOn = '' }) {
  const lines = [checksLine(facts.lint), linksLine(facts.links)].filter(Boolean);

  const programs = r.codeFiles;
  lines.push(programs.length
    ? line('code', 'found', 'Has ' + plural(programs.length, 'file') + ' that can run code', 'Many good skills have scripts. Your agent may run them as you, with your files.', { items: programs.map(f => oneLine(f)) })
    : line('code', 'none', 'No scripts or programs found', 'Decided by file name and permissions. SKILL.md can still tell your agent to run commands.'));
  lines.push(r.downloads.length
    ? line('downloads', 'found', 'Commands that download, install or contact a website on ' + (r.downloads.length >= 20 ? '20 or more lines' : plural(r.downloads.length, 'line')), 'Found by simple patterns such as "curl", "npx" and "npm install". Some may only be examples, or a passing mention.', { items: r.downloads.map(d => oneLine(d.file) + ':' + d.line + '  ' + oneLine(d.text)) })
    : line('downloads', 'none', 'No commands that download or install found', 'Only common ones, such as "curl", "npx" and "npm install", are looked for.'));
  lines.push(r.hooks.length
    ? line('hooks', 'found', 'Mentions hooks', 'Hooks run commands on their own when something happens in the agent.', { items: r.hooks.map(f => oneLine(f)) })
    : line('hooks', 'none', 'No hooks found', 'Hooks run commands on their own when something happens in the agent.'));
  const n = r.steering.length;
  const quoted = r.steering.filter(s => s.quoted).length;
  lines.push(n
    ? line('steering', 'found', (r.moreSteering ? 'Over ' : '') + plural(n, 'line') + ' may try to steer the agent' + (quoted ? ' (' + (quoted === n ? 'all' : quoted) + ' in quotation marks)' : ''), 'These lines match simple text patterns. Many are harmless, and a skill about security may quote an attack on purpose. Read each one and decide.', { steering: true })
    : line('steering', 'none', 'No lines matched the patterns for steering the agent', 'Only a few known patterns, in English, are looked for.'));
  if (r.unread.length) lines.push(line('unread', 'unknown', plural(r.unread.length, 'text file') + ' too big to check', 'Nothing above covers what is in them.', { items: r.unread }));
  if (r.truncated) lines.push(line('truncated', 'unknown', 'Too many files to check them all', 'Only the first ' + r.files.length + ' were read.'));
  if (r.symlinks.length) lines.push(line('symlinks', 'found', 'Has links to other files', 'The files they point to weren\'t read.', { items: r.symlinks.map(f => oneLine(f)) }));

  lines.push(auditLine(audit, source, installed, changed));
  lines.push(changedLine({ changed, installed, installedOn, skillsInRepo: facts.skillsInRepo, source }));
  lines.push(licenceLine(facts.licence, installed));
  lines.push(installs == null
    ? line('popularity', 'unknown', 'Popularity: not known', installed ? 'The install count comes from a skills.sh search, and an installed skill isn\'t looked up.' : 'skills.sh gave no install count.')
    : line('popularity', 'fact', 'Popularity: ' + formatInstalls(installs), 'Counted by skills.sh. It says how many people installed the skill, not whether it\'s good or safe.'));
  lines.push(line('starts', 'fact', r.manualOnly ? 'Runs only when you type /' + oneLine(r.name, 80) : 'Claude can start it on its own',
    r.manualOnly ? 'It never starts by itself.' : 'Claude loads it whenever a request looks like a match.'));

  const count = s => lines.filter(l => l.state === s).length;
  const found = count('found');
  const unknown = count('unknown');
  return {
    lines,
    headline: (found ? plural(found, 'thing') + ' to look at' : 'Nothing found to look at') + (unknown ? ', ' + unknown + ' not known' : '') + '.',
    limits: 'Nothing here says the skill is safe or works well. Nobody ran it or judged its instructions; these are only facts read from its files' + (!installed || (audit && audit.found) ? ' and from skills.sh.' : '.')
  };
}

module.exports = { summarize, readFacts, findLicence, day, FOR_READER };
