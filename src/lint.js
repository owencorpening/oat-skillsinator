// Checks a SKILL.md against the published rules for skills. Each rule, its
// source and the day it was read are in docs/skill-checks.md; keep the two
// together. Plain Node, read-only: the skill's text is only ever looked at,
// and the only question asked of the disk is whether a linked file exists.

const fs = require('fs');
const path = require('path');
const yaml = require('../vendor/js-yaml.min.js');

const DOCS = 'https://github.com/owencorpening/oat-skillsinator/blob/main/docs/skill-checks.md';
const MAX_NAME = 64;
const MAX_DESCRIPTION = 1024;
const MAX_COMPATIBILITY = 500;
const MAX_BODY_LINES = 500;

// spec: the Agent Skills specification requires it. advice: recommended, or
// asked for by Claude's docs only.
const RULES = {
  'frontmatter-missing': 'spec',
  'frontmatter-unclosed': 'spec',
  'frontmatter-yaml': 'spec',
  'name-missing': 'spec',
  'name-length': 'spec',
  'name-characters': 'spec',
  'name-hyphens': 'spec',
  'name-folder': 'spec',
  'name-reserved': 'advice',
  'description-missing': 'spec',
  'description-length': 'spec',
  'description-when': 'advice',
  'description-tags': 'advice',
  'compatibility-length': 'spec',
  'link-missing': 'advice',
  'body-length': 'advice'
};

// Words that say when a skill applies. Any one is enough: this looks for
// descriptions with no hint at all, and doesn't judge the good ones.
const WHEN_RE = /\b(when(ever)?|if|while|before|after|during|once|use (this|it|the|for|to|with|in|on|as|proactively)|used? (for|to|by|when|in|with)|useful|using this|trigger(s|ed)?|invoke[ds]?|activates?|applies|apply (to|this)|asks?|asked|wants?|needs?|mentions?|requests?|for (any|all|tasks?|users?|projects?|working|creating|building|writing))\b/i;
// An opening or closing tag, not a "<" in ordinary text such as "a < b".
const TAG_RE = /<\/?[a-z][\w-]*(\s[^<>]*)?\/?>/i;

const count = text => [...text].length;
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);

// A name close to the one given that follows the rules, to show in a message.
function suggestName(name) {
  return name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, MAX_NAME).replace(/-+$/, '');
}

// The lines of the body with code blocks, code spans and comments blanked out,
// each as long as before, so a place in one is the same place in the file.
function proseLines(lines, from) {
  const out = [];
  let fence = null;
  let comment = false;
  for (let i = from; i < lines.length; i++) {
    const line = lines[i];
    const mark = /^\s*(?:[-*+>]\s+|\d+[.)]\s+)*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
      out.push('');
      continue;
    }
    if (mark && !comment && !(mark[1][0] === '`' && mark[2].includes('`'))) {
      fence = mark[1];
      out.push('');
      continue;
    }
    let text = '';
    for (let at = 0; at < line.length;) {
      if (comment) {
        const end = line.indexOf('-->', at);
        const to = end < 0 ? line.length : end + 3;
        text += ' '.repeat(to - at);
        comment = end < 0;
        at = to;
      } else if (line.startsWith('<!--', at)) {
        comment = true;
      } else if (line[at] === '`') {
        const ticks = /^`+/.exec(line.slice(at))[0].length;
        let end = at + ticks;
        // The closing run has to be exactly as long.
        for (;;) {
          end = line.indexOf('`', end);
          if (end < 0) break;
          let n = 0;
          while (line[end + n] === '`') n++;
          if (n === ticks) break;
          end += n;
        }
        if (end < 0) {
          text += ' '.repeat(line.length - at);
          at = line.length;
        } else {
          text += ' '.repeat(end + ticks - at);
          at = end + ticks;
        }
      } else {
        text += line[at++];
      }
    }
    out.push(text);
  }
  return out;
}

// The links and images in one line: [{ target, start, end }].
function linksIn(line) {
  const out = [];
  const add = (raw, start) => {
    const target = raw.replace(/^<|>$/g, '');
    out.push({ target, start: start + (raw.startsWith('<') ? 1 : 0), end: start + (raw.startsWith('<') ? 1 : 0) + target.length });
  };
  const inline = /\]\(\s{0,9}(<[^<>]{1,2000}>|[^\s()<>]{1,2000}(?:\([^\s()]{0,200}\)[^\s()<>]{0,2000})?)(?:\s{1,9}(?:"[^"]{0,500}"|'[^']{0,500}'))?\s{0,9}\)/g;
  for (let m; (m = inline.exec(line));) add(m[1], m.index + m[0].indexOf(m[1], 2));
  const definition = /^ {0,3}\[[^\]^][^\]]{0,500}\]:\s{0,9}(<[^<>]{1,2000}>|\S{1,2000})/.exec(line);
  if (definition) add(definition[1], definition[0].length - definition[1].length);
  return out;
}

// The file a link names, or null when it isn't clearly a file in the skill:
// a web address, a heading, an absolute path, or a placeholder in an example.
function linkedFile(target) {
  if (/^([a-z][a-z0-9+.-]*:|\/|\\|#|\?|~)/i.test(target)) return null;
  const file = target.replace(/[?#].*$/, '');
  if (!file || /[{}<>$*|]|\.\.\./.test(file)) return null;
  // "[text](url)" in an explanation names no file.
  if (!/[/.]/.test(file)) return null;
  try {
    return decodeURIComponent(file);
  } catch {
    return file;
  }
}

// text: the SKILL.md, as saved or as being edited. folder: where it is, or
// undefined to leave out the checks that need it. Returns
// [{ rule, kind, message, line, start, end }], counted from 0, in order. A
// link-missing also has `file`, the path as written.
function lintSkill(text, { folder, exists = fs.existsSync } = {}) {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/);
  const found = [];
  const add = (rule, message, line, start = 0, end = undefined, file = undefined) => {
    const length = (lines[line] || '').length;
    const f = { rule, kind: RULES[rule], message, line, start: Math.min(start, length), end: end === undefined ? length : Math.min(end, length) };
    if (file !== undefined) f.file = file;
    found.push(f);
  };

  const isRule = line => /^---[ \t]*$/.test(line || '');
  if (!isRule(lines[0])) {
    const first = lines.findIndex(l => l.trim());
    if (first > 0 && isRule(lines[first])) add('frontmatter-missing', 'The frontmatter must start on line 1. Delete the empty lines above it.', first);
    else add('frontmatter-missing', 'No frontmatter. Start the file with "---", then "name:" and "description:" lines, then "---".', 0);
    checkBody(0);
    return found;
  }
  const close = lines.findIndex((l, i) => i > 0 && isRule(l));
  if (close < 0) {
    add('frontmatter-unclosed', 'The frontmatter has no end. Add a line with only "---" after the last field.', 0);
    return found;
  }

  // Where each field starts. Values can run on, but only on indented lines.
  const at = {};
  for (let i = 1; i < close; i++) {
    const m = /^(["']?)([\w-]+)\1\s*:/.exec(lines[i]);
    if (m && !Object.hasOwn(at, m[2])) at[m[2]] = i;
  }
  const where = field => (Object.hasOwn(at, field) ? at[field] : 0);

  let fields = {};
  let readable = true;
  const source = lines.slice(1, close);
  if (source.some(l => l.trim() && !/^\s*#/.test(l))) {
    try {
      // Every value as text, as the specification has it: "name: 123" is "123".
      fields = yaml.load(source.join('\n'), { schema: yaml.FAILSAFE_SCHEMA });
      if (!isMap(fields)) {
        readable = false;
        add('frontmatter-yaml', 'The frontmatter must be "field: value" lines, such as "name: my-skill".', 1);
      }
    } catch (e) {
      readable = false;
      const line = Math.min(1 + ((e.mark && e.mark.line) || 0), close - 1);
      const plain = /^([\w-]+)\s*:\s+[^\s"'|>[{&*!].*?:(\s|$)/.exec(lines[line]);
      if (/duplicated mapping key/.test(e.reason || '')) add('frontmatter-yaml', 'This field is in the frontmatter twice. Keep one.', line);
      else if (plain) add('frontmatter-yaml', `The value of "${plain[1]}" has a colon followed by a space, which YAML doesn't allow. Put quotes around the whole value.`, line);
      else add('frontmatter-yaml', `The frontmatter isn't valid YAML: ${String(e.reason || 'it can\'t be read').slice(0, 120)}. Fix this line, or put quotes around its value.`, line);
    }
  }

  if (readable) {
    checkName(fields.name);
    checkDescription(fields);
    if (Object.hasOwn(fields, 'compatibility')) {
      const c = fields.compatibility;
      const n = typeof c === 'string' ? count(c.trim()) : 0;
      if (n < 1) add('compatibility-length', 'The compatibility field is empty or isn\'t text. Say what the skill needs, or remove the field.', where('compatibility'));
      else if (n > MAX_COMPATIBILITY) add('compatibility-length', `The compatibility text is ${n} characters. Shorten it to ${MAX_COMPATIBILITY} or fewer.`, where('compatibility'));
    }
  }
  checkBody(close + 1);
  return found.sort((a, b) => a.line - b.line || a.start - b.start);

  function checkName(value) {
    const line = where('name');
    if (typeof value !== 'string' || !value.trim()) {
      return add('name-missing', `The skill has no name. Add "name: ${(folder && suggestName(path.basename(folder))) || 'my-skill'}" to the frontmatter.`, line);
    }
    const name = value.trim().normalize('NFKC');
    const start = Math.max(lines[line].indexOf(value.trim(), lines[line].indexOf(':') + 1), 0);
    const flag = (rule, message) => add(rule, message, line, start, start ? start + value.trim().length : undefined);
    const better = suggestName(name);
    const example = better && better !== name ? `, for example "${better}"` : '';
    if (count(name) > MAX_NAME) flag('name-length', `The name is ${count(name)} characters. Shorten it to ${MAX_NAME} or fewer.`);
    if (name !== name.toLowerCase() || !/^[\p{L}\p{M}\p{N}-]+$/u.test(name)) {
      flag('name-characters', `A name can only have lowercase letters, numbers and hyphens. Change it${example}.`);
    } else if (/^-|-$|--/.test(name)) {
      flag('name-hyphens', `A name can't start or end with a hyphen, or have two in a row. Change it${example}.`);
    }
    const dir = folder && path.basename(folder).normalize('NFKC');
    // The folder of a cloned repository is called whatever the clone was called.
    if (dir && dir !== name && !exists(path.join(folder, '.git'))) {
      flag('name-folder', `The name must match the skill's folder, "${dir}". Rename one of them.`);
    }
    const reserved = /anthropic|claude/i.exec(name);
    if (reserved) flag('name-reserved', `Claude's docs don't allow "${reserved[0].toLowerCase()}" in a name, so an upload to Claude may be refused. Choose another if you plan to upload it.`);
  }

  function checkDescription(all) {
    const line = where('description');
    const value = all.description;
    if (typeof value !== 'string' || !value.trim()) {
      return add('description-missing', 'The skill has no description, so an agent can\'t tell when to use it. Add "description:" with what it does and when to use it.', line);
    }
    const description = value.trim();
    const n = count(description);
    if (n > MAX_DESCRIPTION) add('description-length', `The description is ${n} characters. Shorten it to ${MAX_DESCRIPTION} or fewer, and move details to the body.`, line);
    if (TAG_RE.test(description)) add('description-tags', 'Claude\'s docs don\'t allow XML tags, such as <this>, in a description. Write it without the angle brackets.', line);
    // Only the user starts these, so the agent has nothing to decide.
    const manual = /^(true|yes|on|1)$/i.test(all['disable-model-invocation'] || '');
    const elsewhere = typeof all.when_to_use === 'string' && all.when_to_use.trim();
    if (!manual && !elsewhere && !WHEN_RE.test(description)) {
      add('description-when', 'The description doesn\'t say when to use the skill. Add it, for example "Use when the user asks for ...".', line);
    }
  }

  function checkBody(from) {
    const last = lines.length - (lines[lines.length - 1] === '' ? 1 : 0);
    const n = last - from;
    if (n > MAX_BODY_LINES) {
      add('body-length', `The body is ${n} lines, and the advice is under ${MAX_BODY_LINES}. Move details to other files and link to them.`, from + MAX_BODY_LINES);
    }
    if (!folder) return;
    const known = new Map();
    proseLines(lines, from).forEach((line, i) => {
      for (const link of linksIn(line)) {
        const file = linkedFile(link.target);
        if (!file) continue;
        if (!known.has(file)) known.set(file, exists(path.resolve(folder, file)));
        if (!known.get(file)) add('link-missing', `There is no file "${file}" in the skill's folder. Fix the path, which starts at the folder SKILL.md is in, or add the file.`, from + i, link.start, link.end, file);
      }
    });
  }
}

const MAX_SKILLS = 2000;
const MAX_BYTES = 2 * 1024 * 1024;

// Every SKILL.md in a folder: its own, and those of the skills inside it.
// Links to other folders aren't followed.
function findSkillFiles(dir) {
  const out = [];
  (function walk(folder, depth) {
    let entries;
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some(e => e.name === 'SKILL.md' && e.isFile()) && out.length < MAX_SKILLS) out.push(path.join(folder, 'SKILL.md'));
    if (depth >= 8) return;
    for (const e of entries) {
      if (e.isDirectory() && e.name !== '.git' && e.name !== 'node_modules') walk(path.join(folder, e.name), depth + 1);
    }
  })(dir, 0);
  return out;
}

function lintFile(file) {
  if (fs.statSync(file).size > MAX_BYTES) throw new Error('over 2 MB');
  return lintSkill(fs.readFileSync(file, 'utf8'), { folder: path.dirname(path.resolve(file)) });
}

module.exports = { DOCS, RULES, findSkillFiles, lintFile, lintSkill };
