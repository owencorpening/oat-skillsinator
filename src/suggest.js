// Which installed skills fit a task, by the words they share. Plain code on this computer: no model, no network.
// It never turns on, installs or runs a skill. docs/suggestions.md says how well it does, and how that's measured.

// Words that say nothing about what a task is about.
const COMMON = new Set(`a about after again all also am an and any anyone anything are as at be because been before being but by
can cannot could did do does doing done down each else etc every few for from get gets getting give go going good got had has have
having he hello help her here hey hi him his how i if in into is it its just know let like lot many may maybe me might more most much
must my need needs no not now of off ok on once one only onto or other our out over own please put really same she should so some
someone something still such take tell than thanks that the their them then there these they thing things think this those through to
too two under until up us very want wants was way we were what when where whether which while who whose why will with without would
yes yet you your use used user uses using skill skills task tasks whenever asks ask asked mention mentions request requests involved
s t re ve ll d m don doesn didn isn aren won ve`.split(/\s+/));

const ENDS = ['ization', 'isation', 'izing', 'ising', 'ation', 'ating', 'ability', 'ibility', 'ized', 'ised', 'izer', 'iser', 'ated', 'ator',
  'ment', 'able', 'ible', 'ize', 'ise', 'ate', 'ing', 'ion', 'ive', 'er', 'or', 'ed', 'ly'];

// Words that look like a form of another word and mean something else: a presentation isn't a present, nor summer a sum.
const WHOLE = new Set(`presentation statement station apartment department container computer server summer winter corner letter number
paper water dinner river order evening morning ceiling`.split(/\s+/));

// Words that go with nearly any task, such as "write" and "new". They help to put the skills that fit in order, but a
// skill doesn't fit because of these alone.
const WEAK = new Set(`add app application apps best better big build change changes check clean clear code common complete configure
create current different easy edit example file files find first fix follow full generate great help improve include keep kind last
learn long look make manage many new next nice number part plan prepare problem project projects provide quick read ready run save set
setup show simple small start step support thing time tool tools turn type update version week work works working write writes writing
year day text words open old right left play custom guide helper maker expert assistant master practice
back front top bottom side end line piece place case cause result name sort group level list item order amount hour minute month today
tomorrow yesterday people person choose pick move hold bring leave stay stop begin finish happen seem call cut fill real whole extra
main general special`.split(/\s+/).map(stem));

const fold = text => String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// The part of a word its forms share: deploy, deploys, deploying, deployed and deployment are all "deploy".
// Not a real word stem, and it needn't be: only equal matters.
function stem(word) {
  let w = word;
  if (w.length <= 3) return w.length === 3 && /[^s]s$/.test(w) && !/[aiu]s$/.test(w) ? w.slice(0, 2) : w;
  // The two that the endings below get wrong and that skills often use.
  if (/^analy[sz]/.test(w)) return 'analys';
  if (w.startsWith('document')) return 'document';
  w = w.replace(/ies$/, 'y').replace(/(ss|sh|ch|x|z)es$/, '$1').replace(/([^su])s$/, '$1');
  if (WHOLE.has(w)) return w;
  // Longest first, so "migration" loses "ation" as "migrate" loses "ate".
  for (const end of ENDS) {
    // What is left must still look like a word: three letters or more, with a vowel.
    const left = w.slice(0, -end.length);
    if (!w.endsWith(end) || left.length < (/^i[sz]/.test(end) ? 4 : 3) || !/[aeiouy]/.test(left)) continue;
    // cropping, cropped: crop.
    w = left.replace(/([^aeiouls])\1$/, '$1');
    break;
  }
  // cache and caching; query and queries; summary and summarise.
  return w.replace(/e$/, '').replace(/y$/, w.length > 6 ? '' : 'i');
}

// The words of a text that count, each with its stem.
function wordsOf(text) {
  return (fold(text).match(/[\p{L}\p{N}]+/gu) || [])
    .filter(word => word.length > 1 && !COMMON.has(word) && !/^\d+$/.test(word))
    .map(word => ({ word, stem: stem(word) }));
}

// What a description says the skill is for. "Do not use for spreadsheets" would match on just the wrong word.
function purpose(description) {
  return String(description || '')
    // Every line end that "." stops at. With one left in a part, ".*$" below starts over at each match: very slow.
    .split(/(?<=[.!?;])\s+|[\n\r\u2028\u2029]+/)
    .map(part => part.replace(/\b(?:not (?:for|to be used|intended)|(?:do not|don't|never) use|instead of|rather than)\b.*$/i, ''))
    .filter(part => !/^\W*(?:not|never|do not|don't|avoid|skip)\b/i.test(part))
    .join(' ');
}

const NAME_BONUS = 1.5;
const WEAK_SHARE = 0.25;
// Characters read of a description or a name. It's done again for each letter typed, so one endless description would
// freeze the editor. The specification allows 1,024.
const MAX_READ = 10000;

const start = text => String(text || '').slice(0, MAX_READ);

function read(skill) {
  const words = new Map(); // stem -> the word as the skill has it
  for (const { word, stem } of wordsOf(purpose(start(skill.description)))) if (!words.has(stem)) words.set(stem, word);
  const name = new Map(wordsOf(start(skill.name)).map(({ word, stem }) => [stem, word]));
  return { skill, words, name };
}

// The skills that fit the task, best first: [{ skill, words }], with the words of the skill's description (or name)
// that matched. Empty when nothing fits.
function suggest(task, skills, limit = 8) {
  const wanted = [...new Set(wordsOf(String(task).slice(0, 2000)).map(w => w.stem))];
  const all = skills.map(read);
  // A word that few skills have says more than one that many have. The same skill in two places counts once.
  const names = new Set(skills.map(s => s.name)).size;
  const weight = new Map(wanted.map(stem => {
    const having = new Set(all.filter(s => s.words.has(stem) || s.name.has(stem)).map(s => s.skill.name)).size;
    return [stem, Math.log(1 + names / (having || 1)) * (WEAK.has(stem) ? WEAK_SHARE : 1)];
  }));
  return all.map(({ skill, words, name }) => {
    const found = wanted.filter(stem => words.has(stem) || name.has(stem));
    let score = 0;
    for (const stem of found) score += weight.get(stem) * (name.has(stem) ? NAME_BONUS : 1);
    // A long description has more words to match by chance.
    score /= 1 + Math.log10(Math.max(words.size, 10) / 10);
    return { skill, score, words: found.map(stem => words.get(stem) || name.get(stem)), fits: found.some(stem => !WEAK.has(stem)) };
  }).filter(s => s.fits)
    .sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name))
    .slice(0, limit);
}

// Pairs of skills whose descriptions say nearly the same, so that an agent, too, has little to choose by:
// [{ a, b }]. One skill installed in two places isn't a pair.
const ALIKE = 0.6;
const FEW_WORDS = 4;

function lookalikes(skills) {
  const all = [...new Map(skills.map(s => [s.name, s])).values()].map(read).filter(s => s.words.size >= FEW_WORDS);
  const pairs = [];
  all.forEach((a, i) => {
    for (const b of all.slice(i + 1)) {
      let both = 0;
      for (const stem of a.words.keys()) if (b.words.has(stem)) both++;
      if (both / (a.words.size + b.words.size - both) >= ALIKE) pairs.push({ a: a.skill, b: b.skill });
    }
  });
  return pairs;
}

module.exports = { suggest, lookalikes, stem, wordsOf, purpose, MAX_READ };
