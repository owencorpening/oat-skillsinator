// Searches the skills.sh directory.

const API = 'https://skills.sh/api/search';

// owner/repo on GitHub, and a skill name, as the skills CLI accepts them.
// Anything else is refused before it gets near a command line.
const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
const SKILL_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

async function search(query, { signal, fetchImpl = globalThis.fetch } = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const res = await fetchImpl(API + '?q=' + encodeURIComponent(q), {
    signal,
    headers: { accept: 'application/json' }
  });
  if (!res.ok) throw new Error('skills.sh answered ' + res.status);
  const data = await res.json();
  const out = [];
  for (const s of Array.isArray(data && data.skills) ? data.skills : []) {
    const source = typeof s.source === 'string' ? s.source : '';
    const name = typeof s.skillId === 'string' ? s.skillId : typeof s.name === 'string' ? s.name : '';
    if (!REPO_RE.test(source) || !SKILL_RE.test(name)) continue;
    out.push({ name, source, installs: Number.isFinite(s.installs) ? s.installs : null });
  }
  return out;
}

function formatInstalls(n) {
  if (n == null) return '';
  if (n >= 1e6) return (Math.round(n / 1e5) / 10) + 'M installs';
  if (n >= 1e3) return (n >= 1e5 ? Math.round(n / 1e3) : Math.round(n / 100) / 10) + 'K installs';
  return n + (n === 1 ? ' install' : ' installs');
}

function skillsShUrl(source, name) {
  return 'https://skills.sh/' + source + '/' + name;
}

module.exports = { search, formatInstalls, skillsShUrl, REPO_RE, SKILL_RE, API };
