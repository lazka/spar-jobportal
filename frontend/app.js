import { createJobList } from './job-list.js';
import { suggestJobQuery } from './job-search.js';
import { createJobShare } from './job-share.js';
import { filterJobs, filterJobsInMapView, formatDatasetAge, groupSites, loadJobs, siteLocation } from './jobs.js';
import { createMap } from './map.js';
import { searchPlaces } from './place-search.js';
import { changeLanguage, initLanguage, jobLabel, language, locale, t, translateMarkup } from './i18n.js';

/** @import { Coordinates, Job } from './jobs.js' */
/** @import { Place } from './place-search.js' */
/** @typedef {Place | {pair: Coordinates, label: null}} RadiusCenter */

/** @param {string} id */
function $(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing page element: #${id}`);
  return element;
}

/**
 * @template {HTMLElement} T
 * @param {string} id
 * @param {new () => T} type
 */
function control(id, type) {
  const element = $(id);
  if (!(element instanceof type)) throw new Error(`Unexpected control type: #${id}`);
  return element;
}

/**
 * @param {Parameters<typeof jobLabel>[0]} category
 * @param {'allFields' | 'allEmployment' | 'allOrganisations'} emptyLabel
 * @param {() => void} onChange
 */
function createMultiSelect(category, emptyLabel, onChange) {
  const details = control(category, HTMLDetailsElement);
  const wrapper = $(`${category}-control`);
  const options = $(`${category}-options`);
  const valueLabel = $(`${category}-value`);
  const summary = details.querySelector('summary');
  const clear = wrapper.querySelector('button');
  if (!clear) throw new Error(`Missing clear button for ${category}`);
  const values = () => Array.from(options.querySelectorAll('input'))
    .filter(input => input.checked).map(input => input.value);
  const close = () => { details.open = false; };

  options.addEventListener('change', onChange);
  document.addEventListener('click', event => {
    if (details.open && event.target instanceof Node && !wrapper.contains(event.target)) close();
  });
  wrapper.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !details.open) return;
    event.preventDefault();
    close();
    summary?.focus();
  });
  clear.addEventListener('click', () => {
    for (const input of options.querySelectorAll('input')) input.checked = false;
    summary?.focus();
    onChange();
  });

  return {
    values,
    close,
    /** @param {string} value */
    remove(value) {
      for (const input of options.querySelectorAll('input')) {
        if (input.value === value) input.checked = false;
      }
      onChange();
    },
    /** @param {(string | null | undefined)[]} items */
    setOptions(items) {
      const checked = new Set(values());
      const collator = new Intl.Collator(locale());
      const unique = new Set(items.filter(/** @returns {value is string} */ value => typeof value === 'string' && value !== ''));
      const labels = Array.from(unique, value => ({ value, text: jobLabel(category, value) }))
        .sort((a, b) => collator.compare(a.text, b.text));
      options.replaceChildren(...labels.map(({ value, text }) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = value;
        input.checked = checked.has(value);
        label.append(input, text);
        return label;
      }));
    },
    renderSummary() {
      const selected = values();
      valueLabel.textContent = selected.length === 1 ? jobLabel(category, selected[0])
        : selected.length ? t('selectedOptions', { count: selected.length }) : t(emptyLabel);
      clear.hidden = selected.length === 0;
    },
  };
}

window.addEventListener('DOMContentLoaded', async () => {
  const languageToggle = control('language', HTMLButtonElement);
  const appearanceToggle = control('appearance', HTMLButtonElement);
  const root = document.documentElement;
  const appearances = /** @type {const} */ ({
    system: { label: 'appearanceSystem', next: 'light' },
    light: { label: 'appearanceLight', next: 'dark' },
    dark: { label: 'appearanceDark', next: 'system' },
  });
  /** @type {keyof typeof appearances} */
  let appearance = root.dataset.appearance === 'light' || root.dataset.appearance === 'dark'
    ? root.dataset.appearance : 'system';

  function renderAppearance() {
    const { label, next } = appearances[appearance];
    appearanceToggle.title = t('switchAppearance', { current: t(label), next: t(appearances[next].label) });
    appearanceToggle.setAttribute('aria-label', appearanceToggle.title);
  }

  appearanceToggle.addEventListener('click', () => {
    appearance = appearances[appearance].next;
    if (appearance === 'system') delete root.dataset.appearance;
    else root.dataset.appearance = appearance;
    try {
      window.localStorage.setItem('spar-jobportal-appearance', appearance);
    } catch {
      // Keep the selection for the current page.
    }
    renderAppearance();
  });

  function translatePage() {
    root.lang = locale();
    translateMarkup(document);
    document.title = t('title');
    languageToggle.textContent = language() === 'en' ? 'DE' : 'EN';
    languageToggle.setAttribute('aria-label', t('switchLanguage'));
    renderAppearance();
    appearanceToggle.hidden = false;
  }
  try {
    await initLanguage();
    translatePage();
  } finally {
    root.classList.remove('awaiting-language');
  }

  /** @type {Job[]} */
  let jobs;
  /** @type {string | null} */
  let lastUpdated = null;
  let loadState = 'loading';
  let appliedQuery = '';
  /** @type {Job[]} */
  let matches = [];
  /** @type {Job[]} */
  let unmapped = [];
  let showUnmapped = false;
  let sites = groupSites(matches);
  /** @type {string | null} */
  let selected = null;
  /** @type {RadiusCenter | null} */
  let center = null;
  /** @type {Place[]} */
  let placeResults = [];
  /** @type {'' | 'noPlace' | 'placeError' | 'searchingPlace' | 'startingLocation' | 'locating' |
   * 'locationNeedsHttps' | 'locationDenied' | 'locationTimedOut' | 'locationUnavailable'} */
  let placeStatus = '';
  let searchingPlaces = false;
  let placeSearchVersion = 0;
  /** @type {number | undefined} */
  let debounce;
  const search = control('search', HTMLInputElement);
  const locationSearch = control('location-search', HTMLInputElement);
  const suggestionButton = control('job-query-suggestion', HTMLButtonElement);
  const clearKeyword = control('clear-keyword', HTMLButtonElement);
  const clearLocationSearch = control('clear-location-search', HTMLButtonElement);
  const field = createMultiSelect('field', 'allFields', refreshFilters);
  const employment = createMultiSelect('employment', 'allEmployment', refreshFilters);
  const organisation = createMultiSelect('organisation', 'allOrganisations', refreshFilters);
  const advancedToggle = control('advanced-title', HTMLButtonElement);
  const filters = control('filters', HTMLFormElement);
  const filterBar = $('filter-bar');
  const filterPills = $('filter-pills');
  const resetAllFilters = control('reset-all-filters', HTMLButtonElement);
  const nearby = control('nearby', HTMLFormElement);
  const place = control('place', HTMLInputElement);
  const radiusSelect = control('radius', HTMLSelectElement);
  const placeResult = control('place-result', HTMLSelectElement);
  const placeChoices = $('place-choices');
  const placeMessage = $('place-status');
  const dismissPlaceError = control('dismiss-place-error', HTMLButtonElement);
  const findPlaceButton = control('find-place', HTMLButtonElement);
  const useLocationButton = control('use-location', HTMLButtonElement);
  const clearPlace = control('clear-place', HTMLButtonElement);
  const unmappedButton = control('show-unmapped', HTMLButtonElement);
  const unmappedNote = $('unmapped-note');
  const mapViewCheckbox = control('filter-map-view', HTMLInputElement);
  mapViewCheckbox.checked = false;
  const mapViewNote = $('map-view-note');
  const mobileResults = window.matchMedia('(max-width: 760px)');
  const resultsLayout = $('results-layout');
  const viewJobsButton = $('view-jobs');
  const viewMapButton = $('view-map');
  const viewJobsCount = $('view-jobs-count');
  const radius = () => Number(radiusSelect.value);
  const isLocating = () => placeStatus === 'startingLocation' || placeStatus === 'locating';
  const hasPlaceError = () => Boolean(placeStatus) && placeStatus !== 'searchingPlace' && !isLocating();
  // Let Google Maps resolve the device location without sharing its coordinates.
  const directionsOrigin = () => {
    if (center?.label === null) return 'current-location';
    return center?.label ? center.pair : undefined;
  };

  advancedToggle.addEventListener('click', () => {
    filters.hidden = !filters.hidden;
    advancedToggle.setAttribute('aria-expanded', String(!filters.hidden));
    if (filters.hidden) {
      employment.close();
      organisation.close();
    }
  });

  /** @param {'jobs' | 'map'} view */
  function setMobileView(view) {
    resultsLayout.dataset.mobileView = view;
    viewJobsButton.setAttribute('aria-pressed', String(view === 'jobs'));
    viewMapButton.setAttribute('aria-pressed', String(view === 'map'));
  }

  viewJobsButton.addEventListener('click', () => setMobileView('jobs'));
  viewMapButton.addEventListener('click', () => setMobileView('map'));
  $('results-view-switch').hidden = false;

  const jobsTitle = $('jobs-title');
  const mapTitle = $('map-title');
  const map = createMap($('map'), key => {
    selected = key;
    renderActiveFilters();
    renderList();
    if (mobileResults.matches) setMobileView('jobs');
    jobsTitle.focus({ preventScroll: true });
    if (mobileResults.matches) jobsTitle.scrollIntoView({ block: 'start' });
  });

  const jobCount = $('count');
  const shareJob = createJobShare(control('share-dialog', HTMLDialogElement));
  const jobList = createJobList({
    list: $('list'), more: $('more'), backToTop: $('back-to-top'), count: jobCount,
    notice: $('job-notice'), message: $('message')
  }, map ? key => {
    if (mobileResults.matches) {
      setMobileView('map');
      mapTitle.focus({ preventScroll: true });
    }
    mapTitle.scrollIntoView({ block: 'nearest' });
    map.showSite(key);
  } : null, shareJob);

  languageToggle.addEventListener('click', async () => {
    await changeLanguage(language() === 'en' ? 'de' : 'en');
    translatePage();
    renderLastUpdated();
    map?.translate();
    renderPlaceSearch();
    if (loadState === 'ready') {
      renderJobFilters();
      renderActiveFilters();
      renderList(true);
    } else if (loadState === 'error') {
      jobList.showLoadError();
    }
  });

  function renderLastUpdated() {
    if (!lastUpdated) return;
    const time = control('jobs-last-updated', HTMLTimeElement);
    time.dateTime = lastUpdated;
    time.textContent = formatDatasetAge(lastUpdated, locale());
    time.title = new Intl.DateTimeFormat(locale(), {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Vienna'
    }).format(new Date(lastUpdated));
    $('footer-update').hidden = false;
  }

  function renderJobFilters() {
    const coverageNote = $('map-coverage-note');
    const unmappedCount = jobs.filter(job => !job.siteKey).length;
    coverageNote.hidden = unmappedCount === 0;
    coverageNote.textContent = unmappedCount ? t('mapCoverage', { count: unmappedCount }) : '';
    field.setOptions(jobs.map(job => job.jobField));
    employment.setOptions(jobs.flatMap(job => job.workingHours));
    organisation.setOptions(jobs.map(job => job.orgType));
  }

  function renderList(preservePages = false) {
    const limitToMapView = mapViewCheckbox.checked;
    const bounds = limitToMapView ? map?.getBounds() : undefined;
    const visibleJobs = bounds ? filterJobsInMapView(matches, pair => bounds.contains(pair)) : matches;
    const site = selected ? sites.get(selected) : undefined;
    if (site && bounds && !bounds.contains(site.pair)) {
      selected = null;
      renderActiveFilters();
    }
    const displayedJobs = selected && site ? site.jobs : visibleJobs;
    viewJobsCount.textContent = t('viewJobsCount', { count: displayedJobs.length });
    clearKeyword.hidden = !search.value;
    clearLocationSearch.hidden = !locationSearch.value;
    field.renderSummary();
    employment.renderSummary();
    organisation.renderSummary();
    unmappedButton.hidden = !showUnmapped && !unmapped.length;
    unmappedButton.textContent = t('unmappedCount', { count: unmapped.length });
    unmappedButton.setAttribute('aria-pressed', String(showUnmapped));
    unmappedNote.hidden = !showUnmapped;
    $('unmapped-radius-note').hidden = !center;
    mapViewNote.hidden = !limitToMapView;
    let suggestion;
    if (!displayedJobs.length && appliedQuery && appliedQuery === search.value.trim()) {
      const eligibleJobs = filterJobs(jobs, {
        ...jobFilters(), center: showUnmapped ? undefined : center?.pair, radiusKm: radius()
      });
      const candidates = showUnmapped ? eligibleJobs.filter(job => !job.siteKey) : eligibleJobs;
      suggestion = suggestJobQuery(bounds ? filterJobsInMapView(candidates, pair => bounds.contains(pair))
        : candidates, appliedQuery);
    }
    suggestionButton.hidden = !suggestion;
    suggestionButton.value = suggestion ?? '';
    suggestionButton.textContent = suggestion ? t('jobQuerySuggestion', { query: suggestion }) : '';
    jobList.render(displayedJobs, {
      center: center?.pair, directionsOrigin: directionsOrigin(),
      preservePages, limitToMapView
    });
  }

  function renderActiveFilters() {
    /** @type {{label: string, remove: () => void}[]} */
    const pills = [];
    if (center) {
      const label = t('radiusStatus', { radius: radius(), place: center.label ?? t('currentLocation') });
      pills.push({ label: showUnmapped ? t('radiusPaused', { filter: label }) : label, remove: () => {
        clearPlaceSelection();
        refreshFilters();
      } });
    }
    const keyword = search.value.trim();
    if (keyword) pills.push({ label: `“${keyword}”`, remove: () => {
      search.value = '';
      refreshFilters();
    } });
    const locationQuery = locationSearch.value.trim();
    if (locationQuery) pills.push({ label: t('locationFilter', { query: locationQuery }), remove: () => {
      locationSearch.value = '';
      refreshFilters();
    } });

    const selections = { field, employment, organisation };
    /** @type {(keyof typeof selections)[]} */
    const categories = ['field', 'employment', 'organisation'];
    for (const category of categories) {
      const select = selections[category];
      for (const value of select.values()) {
        pills.push({ label: jobLabel(category, value), remove: () => select.remove(value) });
      }
    }
    if (showUnmapped) pills.push({ label: t('unmappedFilter'), remove: () => {
      showUnmapped = false;
      refreshFilters();
    } });
    if (mapViewCheckbox.checked) pills.push({ label: t('filterMapView'), remove: () => {
      mapViewCheckbox.checked = false;
      renderActiveFilters();
      renderList();
    } });
    const site = selected ? sites.get(selected) : undefined;
    if (site) {
      const location = siteLocation(site.jobs);
      pills.push({ label: location ? t('mapSiteFilter', { location }) : t('selectedMapSite'), remove: () => {
        selected = null;
        map?.closePopup();
        renderActiveFilters();
        renderList();
      } });
    }

    filterBar.hidden = pills.length === 0;
    filterPills.replaceChildren(...pills.map(({ label, remove }, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'filter-pill';
      button.setAttribute('aria-label', t('removeFilter', { filter: label }));
      const text = document.createElement('span');
      text.textContent = label;
      const svg = 'http://www.w3.org/2000/svg';
      const icon = document.createElementNS(svg, 'svg');
      icon.setAttribute('viewBox', '0 0 16 16');
      icon.setAttribute('aria-hidden', 'true');
      const cross = document.createElementNS(svg, 'path');
      cross.setAttribute('d', 'm4 4 8 8m0-8-8 8');
      cross.setAttribute('stroke', 'currentColor');
      cross.setAttribute('stroke-width', '2');
      cross.setAttribute('stroke-linecap', 'round');
      icon.append(cross);
      button.append(text, icon);
      button.addEventListener('click', () => {
        remove();
        const remaining = filterPills.querySelectorAll('button');
        (remaining[Math.min(index, remaining.length - 1)] ?? advancedToggle).focus();
      });
      return button;
    }));
  }

  function jobFilters() {
    return {
      locationQuery: locationSearch.value.trim(),
      fields: field.values(),
      workingHours: employment.values(),
      orgTypes: organisation.values()
    };
  }

  function applyFilters(fitView = !mapViewCheckbox.checked) {
    if (loadState !== 'ready') return;
    const radiusKm = radius();
    appliedQuery = search.value.trim();
    const matchingFilters = filterJobs(jobs, { ...jobFilters(), query: appliedQuery });
    unmapped = matchingFilters.filter(job => !job.siteKey);
    const activeCenter = showUnmapped ? undefined : center?.pair;
    matches = showUnmapped ? unmapped : matchingFilters;
    if (activeCenter) matches = filterJobs(matches, { center: activeCenter, radiusKm });
    sites = groupSites(matches);
    if (selected && !sites.has(selected)) selected = null;
    map?.draw(sites, activeCenter, radiusKm, activeCenter && directionsOrigin());
    if (fitView && !showUnmapped) map?.fit();
    renderActiveFilters();
    renderList();
  }

  function refreshFilters() {
    window.clearTimeout(debounce);
    applyFilters();
  }

  /** @param {RadiusCenter} result */
  function selectPlace(result) {
    placeSearchVersion++;
    center = result;
    placeStatus = '';
    renderPlaceSearch();
    applyFilters(true);
  }

  function renderPlaceSearch() {
    const locating = isLocating();
    const hasSearchedPlace = center?.label != null;
    place.disabled = locating;
    findPlaceButton.disabled = locating || searchingPlaces;
    useLocationButton.disabled = searchingPlaces;
    useLocationButton.setAttribute('aria-disabled', String(locating));
    clearPlace.hidden = !place.value && !hasSearchedPlace;
    clearPlace.disabled = locating || searchingPlaces;
    clearPlace.title = t(hasSearchedPlace ? 'clearRadius' : 'clearPlaceSearch');
    clearPlace.setAttribute('aria-label', clearPlace.title);

    const status = placeStatus && placeStatus !== 'startingLocation' ? t(placeStatus) : '';
    const error = hasPlaceError();
    const keptRadius = center && error
      ? ` ${t('radiusKept', { place: center.label ?? t('currentLocation') })}` : '';
    dismissPlaceError.hidden = !error;
    placeMessage.toggleAttribute('data-locating', placeStatus === 'locating');
    const text = status + keptRadius;
    if (placeMessage.textContent !== text) placeMessage.textContent = text;
  }

  function clearPlaceSelection() {
    placeSearchVersion++;
    center = null;
    placeResults = [];
    placeChoices.hidden = true;
    placeStatus = '';
    place.value = '';
    renderPlaceSearch();
  }

  /** @param {Event} event */
  async function findPlace(event) {
    event.preventDefault();
    const query = place.value.trim();
    if (!query || findPlaceButton.disabled) return;
    const version = ++placeSearchVersion;
    searchingPlaces = true;
    placeStatus = 'searchingPlace';
    renderPlaceSearch();
    placeChoices.hidden = true;
    try {
      const results = await searchPlaces(query, language());
      if (version !== placeSearchVersion) return;
      placeResults = results;
      if (!placeResults.length) {
        placeStatus = 'noPlace';
        return;
      }
      if (placeResults.length > 1) {
        placeResult.replaceChildren(...placeResults.map((result, i) =>
          new Option(result.label, String(i))));
        placeChoices.hidden = false;
      }
      selectPlace(placeResults[0]);
    } catch (error) {
      if (version !== placeSearchVersion) return;
      placeStatus = 'placeError';
      console.error(error);
    } finally {
      searchingPlaces = false;
      renderPlaceSearch();
    }
  }

  function locateUser() {
    if (isLocating() || searchingPlaces) return;
    const geolocation = navigator.geolocation;
    if (!window.isSecureContext || !geolocation) {
      placeStatus = window.isSecureContext ? 'locationUnavailable' : 'locationNeedsHttps';
      renderPlaceSearch();
      return;
    }
    const version = ++placeSearchVersion;
    placeStatus = 'startingLocation';
    renderPlaceSearch();
    window.setTimeout(() => {
      if (version !== placeSearchVersion || placeStatus !== 'startingLocation') return;
      placeStatus = 'locating';
      renderPlaceSearch();
    }, 250);
    geolocation.getCurrentPosition(({ coords }) => {
      if (version !== placeSearchVersion) return;
      placeResults = [];
      placeChoices.hidden = true;
      showUnmapped = false;
      place.value = '';
      selectPlace({ pair: [coords.latitude, coords.longitude], label: null });
    }, error => {
      if (version !== placeSearchVersion) return;
      switch (error.code) {
        case error.PERMISSION_DENIED:
          placeStatus = 'locationDenied';
          break;
        case error.TIMEOUT:
          placeStatus = 'locationTimedOut';
          break;
        default:
          placeStatus = 'locationUnavailable';
      }
      renderPlaceSearch();
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300_000 });
  }

  nearby.addEventListener('submit', findPlace);
  useLocationButton.addEventListener('click', locateUser);
  place.addEventListener('input', () => {
    if (hasPlaceError()) placeStatus = '';
    renderPlaceSearch();
  });
  dismissPlaceError.addEventListener('click', () => {
    placeStatus = '';
    renderPlaceSearch();
    place.focus();
  });
  radiusSelect.addEventListener('change', () => { if (center) applyFilters(true); });
  placeResult.addEventListener('change', () => {
    const result = placeResults[Number(placeResult.value)];
    if (result) selectPlace(result);
  });
  clearPlace.addEventListener('click', () => {
    if (center?.label != null) {
      clearPlaceSelection();
      refreshFilters();
    } else {
      place.value = '';
      if (hasPlaceError()) placeStatus = '';
      renderPlaceSearch();
    }
    place.focus();
  });
  renderPlaceSearch();

  try {
    ({ jobs, lastUpdated } = await loadJobs());
  } catch (error) {
    loadState = 'error';
    jobList.showLoadError();
    console.error(error);
    return;
  } finally {
    delete jobCount.dataset.i18n;
  }

  loadState = 'ready';
  renderLastUpdated();
  if (lastUpdated) window.setInterval(renderLastUpdated, 60_000);
  renderJobFilters();
  filters.addEventListener('submit', event => event.preventDefault());
  for (const [input, clear] of [[search, clearKeyword], [locationSearch, clearLocationSearch]]) {
    input.addEventListener('input', () => {
      clear.hidden = !input.value;
      suggestionButton.hidden = true;
      window.clearTimeout(debounce);
      debounce = window.setTimeout(applyFilters, 160);
    });
    clear.addEventListener('click', () => {
      input.value = '';
      input.focus();
      refreshFilters();
    });
  }
  suggestionButton.addEventListener('click', () => {
    search.value = suggestionButton.value;
    refreshFilters();
    (filters.hidden ? jobsTitle : search).focus();
  });
  resetAllFilters.addEventListener('click', () => {
    selected = null;
    showUnmapped = false;
    mapViewCheckbox.checked = false;
    nearby.reset();
    clearPlaceSelection();
    filters.reset();
    refreshFilters();
    advancedToggle.focus();
  });
  unmappedButton.addEventListener('click', () => {
    showUnmapped = !showUnmapped;
    if (showUnmapped) mapViewCheckbox.checked = false;
    applyFilters();
  });
  if (map) {
    $('map-view-filter').hidden = false;
    mapViewCheckbox.addEventListener('change', () => {
      if (mapViewCheckbox.checked && showUnmapped) {
        showUnmapped = false;
        applyFilters();
      } else {
        renderActiveFilters();
        renderList();
      }
    });
    map.onViewChange(() => { if (mapViewCheckbox.checked) renderList(true); });
  }
  applyFilters();
});
