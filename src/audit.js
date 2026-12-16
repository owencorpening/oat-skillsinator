// Asks skills.sh for its security audits of one skill, so Details can show
// them before install. The skills CLI would check these itself, but the
// extension turns its usage reporting off, and that turns its audit check
// off too. Sends only the public repo and skill name.

const { REPO_RE, SKILL_RE, skillsShUrl } = require('./search');

const API = 'https://skills.sh/api/v1/skills/audit/';
// The skills CLI's own rule for a flagged audit.
const FLAGGED_RISKS = new Set(['MEDIUM', 'HIGH', 'CRITICAL']);

// Audit text comes from a web service: one plain line, capped.
function clean(s, max = 400) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function parseAudits(data) {
  const list = data && Array.isArray(data.audits) ? data.audits : [];
  return list.slice(0, 20).map(a => {
    const status = clean(a && a.status, 20).toLowerCase();
    const risk = clean(a && a.riskLevel, 20).toUpperCase();
    return {
      provider: clean(a && a.provider, 60) || 'Unknown',
      status,
      risk: risk || null,
      summary: clean(a && a.summary),
      categories: (Array.isArray(a && a.categories) ? a.categories : []).slice(0, 10)
        .map(c => clean(c, 60).replace(/_/g, ' ').toLowerCase()),
      auditedAt: clean(a && a.auditedAt, 40).slice(0, 10),
      flagged: status === 'warn' || status === 'fail' || FLAGGED_RISKS.has(risk)
    };
  });
}

// Resolves { found, page, audits, flagged } or { found: false, page, note | error }.
// Never rejects.
async function fetchAudit(source, skill, { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  if (!REPO_RE.test(source || '') || !SKILL_RE.test(skill || '')) return { found: false, error: 'No GitHub source to look up.' };
  const page = skillsShUrl(source, skill);
  let res;
  try {
    res = await fetchImpl(API + encodeURIComponent(source) + '/' + encodeURIComponent(skill), {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'application/json' }
    });
  } catch {
    return { found: false, page, error: "Couldn't reach skills.sh." };
  }
  if (res.status === 404) return { found: false, page, note: 'skills.sh has no audit for this skill yet. It audits a skill after its first install.' };
  if (!res.ok) return { found: false, page, error: 'skills.sh answered ' + res.status + '.' };
  let data;
  try {
    data = await res.json();
  } catch {
    return { found: false, page, error: 'skills.sh sent something unreadable.' };
  }
  const audits = parseAudits(data);
  if (!audits.length) return { found: false, page, note: 'skills.sh has no audit for this skill yet.' };
  return { found: true, page, audits, flagged: audits.filter(a => a.flagged).map(a => a.provider) };
}

// "Snyk (critical risk), Socket (warn)" for the install confirmation.
function flaggedText(audit) {
  if (!audit || !audit.found) return '';
  return audit.audits.filter(a => a.flagged)
    .map(a => a.provider + ' (' + (a.risk && FLAGGED_RISKS.has(a.risk) ? a.risk.toLowerCase() + ' risk' : a.status) + ')')
    .join(', ');
}

module.exports = { fetchAudit, parseAudits, flaggedText, API };
