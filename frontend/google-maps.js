import { node } from './dom.js';
import { t } from './i18n.js';

/** @import { Coordinates, RawJob } from './jobs.js' */

/** @typedef {Coordinates | 'current-location'} DirectionsOrigin */

/**
 * @param {RawJob[]} jobs
 * @param {Coordinates | null} coordinates
 */
export function googleMapsDestination(jobs, coordinates) {
  /** @type {Map<string, string>} */
  const addresses = new Map();
  for (const { unit } of jobs) {
    const siteName = unit?.type?.trim();
    const type = siteName || unit?.relatedShop?.shopType?.trim();
    const correctedAddress = siteName ? unit?.coordinateAddress?.trim() : '';
    const address = correctedAddress || unit?.address?.trim();
    if (type && address && !addresses.has(type)) addresses.set(type, address);
  }
  if (addresses.size === 1) {
    const [[type, address]] = addresses;
    return `${type}, ${address}`;
  }
  return coordinates?.join(',') ?? '';
}

/**
 * @param {string} destination
 * @param {DirectionsOrigin | undefined} origin
 */
export function googleMapsLink(destination, origin) {
  const url = new URL(origin ? 'https://www.google.com/maps/dir/' : 'https://www.google.com/maps/search/');
  url.searchParams.set('api', '1');
  if (origin) {
    if (origin === 'current-location') {
      url.searchParams.set('dir_action', 'navigate');
    } else {
      url.searchParams.set('origin', origin.join(','));
    }
    url.searchParams.set('destination', destination);
  } else {
    url.searchParams.set('query', destination);
  }

  const link = node('a', '', 'button');
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const label = document.createTextNode('');
  const arrow = node('span', ' ↗');
  arrow.setAttribute('aria-hidden', 'true');
  const text = node('span');
  text.append(label, arrow);
  link.append(text);
  const translate = () => { label.data = t(origin ? 'googleMapsDirections' : 'openGoogleMaps'); };
  translate();
  return { link, translate };
}
