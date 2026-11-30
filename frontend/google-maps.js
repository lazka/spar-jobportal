import { node } from './dom.js';
import { t } from './i18n.js';

/** @import { Coordinates, RawJob } from './jobs.js' */

/**
 * @param {RawJob[]} jobs
 * @param {Coordinates | null} coordinates
 */
export function googleMapsDestination(jobs, coordinates) {
  /** @type {Map<string, string>} */
  const addresses = new Map();
  for (const { unit } of jobs) {
    const shopType = unit?.relatedShop?.shopType?.trim();
    const address = unit?.address?.trim();
    if (shopType && address && !addresses.has(shopType)) addresses.set(shopType, address);
  }
  if (addresses.size === 1) {
    const [[shopType, address]] = addresses;
    return `${shopType}, ${address}`;
  }
  return coordinates?.join(',') ?? '';
}

/**
 * @param {string} destination
 * @param {Coordinates | undefined} origin
 */
export function googleMapsLink(destination, origin) {
  const url = new URL(origin ? 'https://www.google.com/maps/dir/' : 'https://www.google.com/maps/search/');
  url.searchParams.set('api', '1');
  if (origin) {
    url.searchParams.set('origin', origin.join(','));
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
