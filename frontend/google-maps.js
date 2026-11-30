import { node } from './dom.js';
import { t } from './i18n.js';

/** @import { Coordinates } from './jobs.js' */

/**
 * @param {Coordinates} destination
 * @param {Coordinates | undefined} origin
 */
export function googleMapsLink(destination, origin) {
  const url = new URL(origin ? 'https://www.google.com/maps/dir/' : 'https://www.google.com/maps/search/');
  url.searchParams.set('api', '1');
  if (origin) {
    url.searchParams.set('origin', origin.join(','));
    url.searchParams.set('destination', destination.join(','));
  } else {
    url.searchParams.set('query', destination.join(','));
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
