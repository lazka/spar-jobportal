const BRANCH_CODE = /,\s*(?:IM|MM)\s*\d{2,3}[A-Z]?\s*$/iu;
const LOCATION_SEPARATOR = /\s+(?:(?<punctuation>[-–—|])|in(?:\s+der)?|im\s+Raum)\s+/giu;
const GENDER_MARKER = /\((?:m\/w|w\/m)\/d\)/iu;
const STORE_NAME = /^(?:TANN\s+)?(?:EUROSPAR|INTERSPAR|SPAR)[\s–—-]+\S/iu;
const POSTAL_ADDRESS = /(?:^|,\s*)\d{4}\s+\p{L}/u;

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
