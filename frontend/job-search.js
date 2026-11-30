// Each group lists accepted query terms in `terms` and a `title` pattern
// for matching additional normalized job titles. A `withTerm` limits the rule
// to queries that also contain that word. Literal matches still count.
const TITLE_SYNONYMS = [
  {
    terms: ['Lehre', 'Lehrstelle', 'Lehrstellen', 'Lehrling', 'Lehrlinge', 'Azubi', 'Azubis'],
    title: /\b(?:lehre|doppellehre|lehrstellen?|lehrlinge?|azubis?)\b/u
  },
  {
    terms: ['Verkaufskraft', 'Verkaufskräfte', 'Verkaufsmitarbeiter', 'Verkaufsmitarbeiterin', 'Verkaufsmitarbeiterinnen',
      'Verkäufer', 'Verkäuferin', 'Verkäuferinnen'],
    title: /\b(?:verkaufer(?:in(?:nen)?)?|verkaufskrafte?|verkaufsmitarbeiter(?:in(?:nen)?)?|mitarbeiter(?::?in(?:nen)?)?[\s\p{Pd}]+verkauf)\b/u
  },
  {
    terms: ['Fahrer', 'Fahrerin', 'Fahrerinnen', 'Lenker', 'Lenkerin', 'Lenkerinnen'],
    withTerm: 'LKW',
    title: /\blkw[\s\p{Pd}]+(?:fahrer|lenker)(?:in(?:nen)?)?\b/u
  },
  {
    terms: ['Kassa', 'Kasse', 'Kassenaufsicht', 'Kassier', 'Kassierin', 'Kassierer', 'Kassiererin',
      'Kassakraft', 'Kassakräfte', 'Kassenkraft', 'Kassenkräfte'],
    title: /\b(?:kassa|kasse|kassier(?:er(?:in)?|in)?\b)/u
  },
  {
    terms: ['Leitung', 'Leiter', 'Leiterin', 'Leiterinnen'],
    title: /\b(?:abteilungs|bereichs|betriebs|feinkostgebiets|filial(?:gebiets)?|markt|projekt|regional|restaurant|team)?leit(?:ung|er(?:in(?:nen)?)?)\b/u
  },
  {
    terms: ['Bereichsleitung', 'Bereichsleiter', 'Bereichsleiterin', 'Bereichsleiterinnen'],
    title: /\bbereichsleit(?:ung|er(?:in(?:nen)?)?)\b/u
  },
  {
    terms: ['Abteilungsleitung', 'Abteilungsleiter', 'Abteilungsleiterin'],
    title: /\babteilungsleit(?:ung|er(?:in)?)\b/u
  },
  {
    terms: ['Filialleitung', 'Filialleiter', 'Filialleiterin', 'Marktleitung', 'Marktleiter', 'Marktleiterin'],
    title: /\b(?:filial|markt)leit(?:ung|er(?:in)?)\b/u
  },
  {
    terms: ['Stv', 'stellvertretend', 'stellvertretende', 'stellvertretender'],
    title: /\b(?:stv|stellvertretend(?:e[rmns]?)?)\b/u
  },
  {
    terms: ['Metzger', 'Metzgerin', 'Fleischer', 'Fleischerin', 'Fleischhauer', 'Fleischhauerin',
      'Fleischhacker', 'Fleischhackerin', 'Fleischhackerinnen',
      'Fleischverarbeiter', 'Fleischverarbeiterin', 'Fleischverarbeiterinnen', 'Fleischverarbeitung'],
    title: /\b(?:(?:metzger|fleischer|fleischhauer)(?:in)?|(?:fleischhacker|fleischverarbeiter)(?:in(?:nen)?)?|fleischverarbeitung)\b/u
  },
  {
    terms: ['Koch', 'Köchin'],
    title: /\bkoch(?:in)?\b/u
  },
  {
    terms: ['Küchenhilfe', 'Küchenhilfen', 'Küchengehilfe', 'Küchengehilfen', 'Küchengehilfin', 'Küchengehilfinnen'],
    title: /\bkuchen(?:hilfen?|gehilf(?:en?|in(?:nen)?))\b/u
  },
  {
    terms: ['Spüler', 'Spülerin', 'Spülerinnen', 'Abwäscher', 'Abwäscherin', 'Abwäscherinnen'],
    title: /\b(?:spuler|abwascher)(?:in(?:nen)?)?\b/u
  }
].map(group => ({
  ...group,
  terms: group.terms.map(label => ({ label, key: normalizeSearch(label) })),
  withTerm: group.withTerm ? { label: group.withTerm, key: normalizeSearch(group.withTerm) } : undefined
}));
const CONTEXT_TERMS = TITLE_SYNONYMS.flatMap(group => group.withTerm ? [group.withTerm] : []);

// Keep these established role pairs searchable even when a snapshot lacks the colon form.
const KNOWN_GENDERED_ROLES = ['backer', 'konditor', 'verkaufer'];
const GENDER_COLON = /(\p{L}+):(?=in(?:nen)?(?![\p{L}\p{N}]))/gu;
const QUERY_WORD = /[^\s\p{Pd}]+/gu;
const LOCATION_WORD = /[\p{L}\p{N}]+/gu;
const TITLE_CONJUNCTION = /(?<![\p{L}\p{N}])(?:und|&)(?![\p{L}\p{N}])/u;
/** @type {Record<string, string>} */
const UMLAUT_DIGRAPHS = { ä: 'ae', ö: 'oe', ü: 'ue' };

/** @typedef {{searchTitle: string, compactTitle: string, spelledTitle: string, searchRoles: string[]}} SearchableTitle */

/** @param {string | null | undefined} text */
function normalizeSearch(text) {
  return (text ?? '').normalize('NFKD').replace(/\p{M}/gu, '')
    .toLocaleLowerCase('de-AT').replaceAll('ß', 'ss');
}

/** @param {string} text */
function normalizeSpelledUmlauts(text) {
  return normalizeSearch(text.normalize('NFC').replace(/[äöü]/giu, letter => UMLAUT_DIGRAPHS[letter.toLowerCase()]));
}

/** @param {string} text */
function withoutGenderColon(text) {
  return text.replace(GENDER_COLON, '$1');
}

/** @param {string} word */
function feminineRoleBase(word) {
  return /^(\p{L}+)in(?:nen)?\.?$/u.exec(word)?.[1];
}

/**
 * Learn role bases from explicit title forms such as `Einkäufer:in`, then
 * index those bases on every listing, including listings with a bare role.
 * @param {{title?: string | null}[]} jobs
 * @returns {SearchableTitle[]}
 */
export function indexJobTitles(jobs) {
  const titles = jobs.map(({ title }) => ({
    searchTitle: normalizeSearch(title),
    spelledTitle: withoutGenderColon(normalizeSpelledUmlauts(title ?? ''))
  }));
  const genderedRoles = new Set(KNOWN_GENDERED_ROLES);
  for (const { searchTitle } of titles) {
    for (const match of searchTitle.matchAll(GENDER_COLON)) genderedRoles.add(match[1]);
  }
  return titles.map(({ searchTitle, spelledTitle }) => {
    const compactTitle = withoutGenderColon(searchTitle);
    const roles = new Set();
    for (const word of compactTitle.match(/\p{L}+/gu) ?? []) {
      const role = genderedRoles.has(word) ? word : feminineRoleBase(word);
      if (role && genderedRoles.has(role)) roles.add(role);
    }
    return { searchTitle, compactTitle, spelledTitle, searchRoles: [...roles] };
  });
}

/**
 * @param {string} input A single query word
 * @param {string} word The normalized query word
 * @param {typeof TITLE_SYNONYMS} synonyms
 */
function createTermMatcher(input, word, synonyms) {
  if (word === 'und' || word === '&') {
    /** @param {SearchableTitle} job */
    return ({ searchTitle }) => TITLE_CONJUNCTION.test(searchTitle);
  }
  const synonymKey = word.replace(/(?::in(?:nen)?\.?|\.)$/u, '');
  const compactWord = withoutGenderColon(word);
  const spelledWord = withoutGenderColon(normalizeSpelledUmlauts(input));
  // Fold digraphs only when looking up known aliases or role words, not for substring matching.
  const lookupKey = synonymKey.replace(/([aou])e/gu, '$1');
  const synonym = (synonyms.find(group => group.terms.some(term => term.key === synonymKey)) ??
    synonyms.find(group => group.terms.some(term => term.key === lookupKey)))?.title;
  const role = feminineRoleBase(compactWord);
  const lookupRole = feminineRoleBase(compactWord.replace(/([aou])e/gu, '$1'));
  /** @param {SearchableTitle} job */
  return ({ searchTitle, compactTitle, spelledTitle, searchRoles }) =>
    searchTitle.includes(word) || compactTitle.includes(compactWord) ||
    spelledTitle.includes(spelledWord) || synonym?.test(searchTitle) ||
    (role !== undefined && searchRoles.includes(role)) ||
    (lookupRole !== undefined && searchRoles.includes(lookupRole));
}

/** @param {string} query */
function queryTerms(query) {
  const words = Array.from(query.matchAll(QUERY_WORD), match => ({
    input: match[0], word: normalizeSearch(match[0]),
    start: match.index, end: match.index + match[0].length
  }));
  const queryWords = new Set(words.map(({ word }) => word));
  const synonyms = TITLE_SYNONYMS.filter(group => !group.withTerm || queryWords.has(group.withTerm.key));
  return words.map(({ input, word, start, end }) => ({
    word, start, end, matches: createTermMatcher(input, word, synonyms)
  }));
}

/** @param {string} query */
export function createTitleMatcher(query) {
  const terms = queryTerms(query);
  /** @param {SearchableTitle} job */
  return job => terms.every(term => term.matches(job));
}

/** @param {string} query */
export function createLocationMatcher(query) {
  const terms = normalizeSearch(query).match(LOCATION_WORD);
  if (!terms) return () => true;
  const spelledTerms = normalizeSpelledUmlauts(query).match(LOCATION_WORD);
  /** @param {string | null | undefined} location */
  return location => {
    if (!location) return false;
    // Whole words keep a search for Wien from matching Wiener Straße in another town.
    const words = normalizeSearch(location).match(LOCATION_WORD);
    if (words && terms.every(term => words.includes(term))) return true;
    const spelledWords = normalizeSpelledUmlauts(location).match(LOCATION_WORD);
    return !!spelledWords && !!spelledTerms && spelledTerms.every(term => spelledWords.includes(term));
  };
}

/**
 * @param {string} word
 * @param {string} candidate
 */
function isOneEditApart(word, candidate) {
  if (word === candidate || Math.abs(word.length - candidate.length) > 1) return false;
  const [shorter, longer] = word.length <= candidate.length ? [word, candidate] : [candidate, word];
  let firstDifference = 0;
  while (firstDifference < shorter.length && shorter[firstDifference] === longer[firstDifference]) {
    firstDifference++;
  }
  if (shorter.length < longer.length) {
    return shorter.slice(firstDifference) === longer.slice(firstDifference + 1);
  }
  if (shorter.slice(firstDifference + 1) === longer.slice(firstDifference + 1)) return true;
  return shorter[firstDifference] === longer[firstDifference + 1] &&
    shorter[firstDifference + 1] === longer[firstDifference] &&
    shorter.slice(firstDifference + 2) === longer.slice(firstDifference + 2);
}

/**
 * Suggest a one-word correction using only jobs eligible under the active filters.
 * @param {(SearchableTitle & {title?: string | null})[]} jobs
 * @param {string} query
 */
export function suggestJobQuery(jobs, query) {
  const terms = queryTerms(query).map(term => {
    /** @param {{key: string, label: string}} candidate */
    const matchCorrection = candidate => {
      const corrected = query.slice(0, term.start) + candidate.label + query.slice(term.end);
      return { ...candidate, matches: createTitleMatcher(corrected) };
    };
    const aliases = TITLE_SYNONYMS.flatMap(group => {
      // Equivalent spellings in one group should not compete as separate suggestions.
      const alias = group.terms.find(({ key }) => isOneEditApart(term.word, key));
      return alias ? [matchCorrection(alias)] : [];
    });
    const contexts = CONTEXT_TERMS.filter(({ key }) => isOneEditApart(term.word, key)).map(matchCorrection);
    return { ...term, aliases, contexts };
  });
  /** @type {Map<string, {start: number, end: number, word: string, count: number}>} */
  const corrections = new Map();
  for (const job of jobs) {
    const missing = terms.filter(term => !term.matches(job));
    if (!missing.length) return;
    for (const term of terms) {
      const { word: typo, start, end, aliases, contexts } = term;
      const checkTitleWords = missing.length === 1 && missing[0] === term && /^\p{L}{4,}$/u.test(typo);
      if (!checkTitleWords && !contexts.length) continue;
      const candidates = new Map();
      if (checkTitleWords) {
        // Use the role before the gender marker; hours and the address often follow it.
        const role = (job.title ?? '').split(/\((?:m\/w|w\/m)\/d\)/iu, 1)[0];
        for (const word of role.match(/\p{L}+/gu) ?? []) {
          const normalized = normalizeSearch(word);
          if (isOneEditApart(typo, normalized) && !candidates.has(normalized)) candidates.set(normalized, word);
        }
      }
      // Correcting a context word can also make another query word match.
      for (const { key, label, matches } of checkTitleWords ? [...aliases, ...contexts] : contexts) {
        if (!candidates.has(key) && matches(job)) candidates.set(key, label);
      }
      for (const [normalized, word] of candidates) {
        const key = `${start}:${normalized}`;
        const correction = corrections.get(key);
        if (correction) correction.count++;
        else corrections.set(key, { start, end, word, count: 1 });
      }
    }
  }
  const [best, next] = [...corrections.values()].sort((a, b) => b.count - a.count);
  if (!best || best.count === next?.count) return;
  return query.slice(0, best.start) + best.word + query.slice(best.end);
}
