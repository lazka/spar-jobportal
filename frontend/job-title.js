const BRANCH_CODE = /,\s*(?:IM|MM)\s*\d{2,3}[A-Z]?\s*$/iu;
const LOCATION_SEPARATOR = /\s+(?:(?<punctuation>[-–—|])|in(?:\s+der)?|im\s+Raum)\s+/giu;
const GENDER_MARKER = /\((?:m\/w|w\/m)\/d\)/iu;
const STORE_NAME = /^(?:TANN\s+)?(?:EUROSPAR|INTERSPAR|SPAR)[\s–—-]+\S/iu;
const POSTAL_ADDRESS = /(?:^|,\s*)\d{4}\s+\p{L}/u;
const HOUR_COUNT = String.raw`\d+(?:[.,]\d+)?`;
const HOUR_AMOUNT = String.raw`(?:(?:ab|bis)\s+|geringfügig\s*[-–—]\s*)?${HOUR_COUNT}(?:\s*(?:[-–—]|bis)\s*${HOUR_COUNT})?`;
const WEEKLY_UNIT = String.raw`(?:Wochenstunden\b|(?:Std\.?|Stunden|h)\s*(?:\/\s*Wo(?:che)?\b\.?|pro\s+Woche\b|Wo\/))`;
const WEEKDAY = '(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag)';
const MARGINAL_WORKDAYS = String.raw`geringfügig(?:\s*[-–—]\s*|\s+)${WEEKDAY}(?:\s+(?:oder|und)\s+${WEEKDAY})?\b`;
// SPAR also uses bare "Std." and "Stunden" for weekly hours. Preserve the source text, including typos.
const WEEKLY_HOURS = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?<!\d[.,])(?:(?:${HOUR_AMOUNT}|geringfügig)\s*${WEEKLY_UNIT}|${HOUR_AMOUNT}\s*(?:Std\.|Stunden\b)(?!\p{L}|\s*(?:\/|pro\b))|${MARGINAL_WORKDAYS})`,
  'iu'
);
const EMPLOYMENT_SCHEDULE = /(?<![\p{L}\p{N}])(?:(?:geringfügig|vollzeit|teilzeit)(?=\s*(?:$|[,;:)|]|[-–—](?:\s|$)))|(?:teilzeit(?:\s+bis\s+|\s*\/\s*)vollzeit|vollzeit\s*\/\s*teilzeit)(?![\p{L}\p{N}]))/iu;
const HOURS_SEPARATOR = /^(?<separator>[,;:|–—-])[,;:|–—-]*\s*/u;

/** @param {string | null | undefined} title */
export function extractWeeklyHours(title) {
  if (!title) return null;
  const hours = WEEKLY_HOURS.exec(title);
  const rest = hours ? removeScheduleMatch(title, hours) : title;
  const employment = EMPLOYMENT_SCHEDULE.exec(rest);
  return [hours?.[0], employment?.[0]].filter(Boolean).join(', ') || null;
}

/** @param {string | null | undefined} title */
export function removeWeeklyHours(title) {
  if (!title) return title;
  const hours = WEEKLY_HOURS.exec(title);
  const rest = hours ? removeScheduleMatch(title, hours) : title;
  const employment = EMPLOYMENT_SCHEDULE.exec(rest);
  return employment ? removeScheduleMatch(rest, employment) : rest;
}

/**
 * @param {string} title
 * @param {RegExpExecArray} match
 */
function removeScheduleMatch(title, match) {
  let before = title.slice(0, match.index).trimEnd();
  let after = title.slice(match.index + match[0].length).trimStart();
  if (before.endsWith('(') && after.startsWith(')')) {
    before = before.slice(0, -1).trimEnd();
    after = after.slice(1).trimStart();
  }

  const prefix = before.replace(/\s*[,;:|–—-]+$/u, '');
  const separator = HOURS_SEPARATOR.exec(after);
  const suffix = after.slice(separator?.[0].length ?? 0).trimEnd();
  if (!prefix || !suffix) return prefix || suffix;
  if (prefix.endsWith('(') || suffix.startsWith(')')) return `${prefix}${suffix}`;

  const punctuation = separator?.groups?.separator;
  if (punctuation === ',' || punctuation === ';' || punctuation === ':') return `${prefix}${punctuation} ${suffix}`;
  return punctuation ? `${prefix} ${punctuation} ${suffix}` : `${prefix} ${suffix}`;
}

/** @param {string} text */
function placeKey(text) {
  return text.normalize('NFC').toLocaleLowerCase('de-AT').replaceAll('ß', 'ss')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** @param {string} text */
function addressPlaceKey(text) {
  return placeKey(text.replace(/\b\d{4}\b/gu, ''));
}

/**
 * @param {string} key
 * @param {string} place
 */
function startsWithPlace(key, place) {
  return key === place || key.startsWith(`${place} `);
}

/** @param {import('./jobs.js').RawJob} job */
export function cleanJobTitle({ title, location, state, unit }) {
  if (!title || (!location?.trim() && !unit?.address?.trim())) return title;

  const role = title.trim().replace(BRANCH_CODE, '');
  // The place distinguishes otherwise generic unsolicited application titles.
  if (/^Initiativbewerbung\b/iu.test(role)) return role;

  const places = [location, unit?.address]
    .flatMap(value => value?.split(/[,/]/u) ?? [])
    .map(addressPlaceKey)
    .filter(value => /\p{L}/u.test(value) && value !== 'österreich');
  const stateKey = typeof state === 'string' ? placeKey(state) : '';

  for (const { 0: separator, index, groups } of role.matchAll(LOCATION_SEPARATOR)) {
    const prefix = role.slice(0, index);
    const suffix = role.slice(index + separator.length);
    const punctuation = groups?.punctuation;
    if (GENDER_MARKER.test(suffix)) continue;
    if (punctuation && punctuation !== '|' && /\d$/u.test(prefix) && /^\d/u.test(suffix)) continue;

    const place = addressPlaceKey(suffix).replace(/^(?:raum )+/u, '');
    if (punctuation &&
        (STORE_NAME.test(suffix) || POSTAL_ADDRESS.test(suffix) || (place && place === stateKey))) {
      return prefix;
    }

    // Match the listing or address even when the title adds a district or street.
    const town = place.replace(/^tann /u, '');
    if (place && places.some(known =>
      startsWithPlace(town, known.replace(/^raum /u, '')) || startsWithPlace(known, place))) {
      return prefix;
    }
  }

  // A plain place name can follow the gender marker.
  const marker = GENDER_MARKER.exec(role);
  if (marker) {
    const markerEnd = marker.index + marker[0].length;
    const suffix = placeKey(role.slice(markerEnd));
    if (suffix && (places.includes(suffix) || suffix === stateKey)) return role.slice(0, markerEnd);
  }
  return role;
}
