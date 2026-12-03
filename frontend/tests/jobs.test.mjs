import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestJobQuery } from '../job-search.js';
import { filterJobs, filterJobsInMapView, formatDatasetAge, groupSites, jobLocation, normalizeJobDataset, normalizeJobs, siteLocation, summarizeSiteJobs, UNKNOWN_ORG_TYPE } from '../jobs.js';

/** @type {import('../jobs.js').Coordinates} */
const vienna = [48.2082, 16.3738];
const jobs = normalizeJobs([
  { title: 'Verkäufer:in in der Thaliastraße', location: 'Ottakring', jobField: 'Verkauf',
    employmentType: 'Vollzeit / Teilzeit', unit: { address: 'Beispielstraße', name: 'INTERSPAR', coordinates: vienna } },
  { title: 'Feinkost', jobField: 'Verkauf', employmentType: 'Vollzeit',
    unit: { coordinates: [47.0707, 15.4395] } },
  { title: 'Kassa', jobField: 'Verkauf', employmentType: 'Teilzeit' }
]);

await test('job dataset preserves its timestamp and accepts older data without one', () => {
  const rawJobs = [{ title: 'Feinkost' }];
  const lastUpdated = '2026-11-25T21:21:10+00:00';
  assert.deepEqual(normalizeJobDataset({ jobs: rawJobs, lastUpdated }), {
    jobs: normalizeJobs(rawJobs), lastUpdated,
  });
  assert.equal(normalizeJobDataset({ jobs: rawJobs, lastUpdated: 'invalid' }).lastUpdated, null);
  assert.equal(normalizeJobDataset(rawJobs).lastUpdated, null);
});

await test('dataset age is relative and localized', () => {
  const lastUpdated = '2026-11-25T11:00:00+00:00';
  const fourHoursLater = Date.parse('2026-11-25T15:12:00Z');
  assert.equal(formatDatasetAge(lastUpdated, 'en-GB', fourHoursLater), '4 hours ago');
  assert.equal(formatDatasetAge(lastUpdated, 'de-AT', fourHoursLater), 'vor 4 Stunden');
  assert.equal(formatDatasetAge(lastUpdated, 'en-GB', Date.parse(lastUpdated)), 'now');
});

await test('job cards prefer the unit address and fall back to the listing location', () => {
  assert.equal(jobLocation(jobs[0]), 'Beispielstraße');
  assert.equal(jobLocation({ unit: { address: ' ' }, location: ' Ottakring ' }), 'Ottakring');
  assert.equal(jobLocation(jobs[2]), '');
});

await test('location search matches unit addresses regardless of map coverage and ignores listing locations', () => {
  const openings = normalizeJobs([
    { id: 1, title: 'Feinkost', location: 'Ottakring',
      unit: { address: 'Thaliastraße 21, 1160 Wien', coordinates: vienna } },
    { id: 2, title: 'Kassa', location: 'Wien', unit: { address: 'Wien' } },
    { id: 3, title: 'Kassa', location: 'Pöchlarn',
      unit: { address: 'Wiener Straße 10, 3380 Pöchlarn' } },
    { id: 4, title: 'Kassa', location: '1180 Wien', unit: { address: 'Neustift, 1190 Wien' } },
  ]);

  assert.deepEqual(filterJobs(openings, { locationQuery: 'WIEN' }), [openings[3], openings[2], openings[1], openings[0]]);
  assert.deepEqual(filterJobs(openings, { locationQuery: 'Ottakring' }), []);
  assert.deepEqual(filterJobs(openings, { locationQuery: 'Wien, 1160' }), [openings[0]]);
  assert.deepEqual(filterJobs(openings, { locationQuery: '3380 Pochlarn' }), [openings[2]]);
  assert.deepEqual(filterJobs(openings, { locationQuery: 'Poechlarn' }), [openings[2]]);
  assert.deepEqual(filterJobs(openings, { locationQuery: '1180 Wien' }), []);
  assert.deepEqual(filterJobs(openings, { locationQuery: '1190 Wien' }), [openings[3]]);
  assert.deepEqual(filterJobs(openings, { query: 'Feinkost', locationQuery: 'Wien' }), [openings[0]]);
  assert.deepEqual(filterJobs(openings, { locationQuery: 'Wien', center: vienna, radiusKm: 5 }), [openings[0]]);
});

await test('location search also matches the verified address spelling', () => {
  const [opening] = normalizeJobs([{
    location: '8010 Graz',
    unit: {
      address: 'Conr. v. Hötzendorf Straße 37A, 8010 Graz',
      coordinateAddress: 'Conrad-v.-Hötzendorf-Straße 37a, 8010 Graz',
    },
  }]);

  assert.deepEqual(filterJobs([opening], { locationQuery: 'Conrad-v.-Hötzendorf-Straße 37a' }), [opening]);
  assert.deepEqual(filterJobs([opening], { locationQuery: 'Conr. v. Hötzendorf Straße 37A' }), [opening]);
  assert.deepEqual(filterJobs([opening], { locationQuery: 'Hoetz 37a' }), [opening]);
  assert.deepEqual(filterJobs([opening], { locationQuery: 'zendorf' }), [opening]);
  assert.equal(jobLocation(opening), opening.unit?.address);
});

await test('weekly hours keep the wording from titles, including bare Std. and source typos', () => {
  const openings = normalizeJobs([
    { title: 'Mitarbeiter Kassa, 20 bis 38,50 Std./Woche, IM07', employmentType: 'Teilzeit / Vollzeit' },
    { title: 'Assistenz VZ od. TZ ab 20h/Wo.' },
    { title: 'Verkäufer Geringfügig - 38,5 Std./Wo' },
    { title: 'Verkäufer 20-38.5 Std. Wo/' },
    { title: 'Kassa 9 Std./Wo, Frühdienst 6–10 Uhr', employmentType: 'Geringfügig' },
    { title: 'Feinkost 30-3805 Std./Wo' },
    { title: 'Mitarbeiter Verkauf - 20 bis 38,5 Std. - Oberndorf' },
    { title: 'Verkäufer Feinkost,30 Std. - 1180 Wien' },
    { title: 'Reinigungskraft Geringfügig Std./Wo', employmentType: 'Geringfügig' },
    { title: 'Verkauf 4 Std./Tag' },
    { title: 'Verkauf 4 Std. pro Tag' },
    { title: 'Verkauf 6–10 Uhr, 4-Tage-Woche, 1180 Wien' },
    { title: 'Verkauf Vollzeit', employmentType: 'Vollzeit' },
    { title: null },
  ]);

  assert.deepEqual(openings.map(job => job.weeklyHoursText), [
    '20 bis 38,50 Std./Woche', 'ab 20h/Wo.', 'Geringfügig - 38,5 Std./Wo',
    '20-38.5 Std. Wo/', '9 Std./Wo', '30-3805 Std./Wo', '20 bis 38,5 Std.', '30 Std.',
    'Geringfügig Std./Wo', null, null, null, 'Vollzeit', null,
  ]);
});

await test('bare Stunden moves to the weekly hours display without treating daily hours as weekly', () => {
  const openings = normalizeJobs([
    { title: 'Abteilungsleitung Haustechnik  38,5 Stunden' },
    { title: 'Verkauf 20–30 Stunden/Woche' },
    { title: 'Verkauf 4 Stunden/Tag' },
    { title: 'Verkauf 4 Stunden pro Tag' },
  ]);

  assert.deepEqual(openings.map(job => [job.title, job.weeklyHoursText]), [
    ['Abteilungsleitung Haustechnik', '38,5 Stunden'],
    ['Verkauf', '20–30 Stunden/Woche'],
    ['Verkauf 4 Stunden/Tag', null],
    ['Verkauf 4 Stunden pro Tag', null],
  ]);
});

await test('display and title search omit places, branch codes, and extracted hours', () => {
  const openings = normalizeJobs([
    { title: 'Mitarbeiter Kassa für unser maxi.restaurant (m/w/d), 30 - 40 Std./Woche, MM07G',
      unit: { address: 'Kaprunerstraße 50, 5671 Bruck an der Glocknerstraße' } },
    { title: 'Verkäufer Feinkost - Jause & Snacks (m/w/d) 20-25 Std./Wo in Nüziders',
      location: 'Nüziders' },
    { title: 'Verkäufer Trockensortiment (m/w/d) 30 Std./Wo - 1100 Wien, Favoritenstrasse',
      location: 'Favoritenstrasse 183, 1100 Wien' },
    { title: 'Mitarbeiter Kassa (m/w/d) - 20 bis 38,5 Std./Wo - SPAR Leichtfried Oberndorf',
      location: 'Oberndorf' },
    { title: 'Büromitarbeiter (m/w/d) - Verkaufsservice INTERSPAR', location: 'Salzburg' },
    { title: 'Verkäufer:in in der Thaliastraße', unit: { address: 'Thaliastraße 21, 1160 Wien' } },
    { title: 'Lehrling Einzelhandel (m/w/d) - Thaliastraße, 1160 Wien', location: '1160 Wien' },
    { title: 'Koch (m/w/d), 2500 - 3000 Euro - 5020 Salzburg', location: '5020 Salzburg' },
  ]);
  assert.deepEqual(openings.map(job => job.title), [
    'Mitarbeiter Kassa für unser maxi.restaurant (m/w/d)',
    'Verkäufer Feinkost - Jause & Snacks (m/w/d)',
    'Verkäufer Trockensortiment (m/w/d)',
    'Mitarbeiter Kassa (m/w/d)',
    'Büromitarbeiter (m/w/d) - Verkaufsservice INTERSPAR',
    'Verkäufer:in',
    'Lehrling Einzelhandel (m/w/d)',
    'Koch (m/w/d), 2500 - 3000 Euro',
  ]);
  assert.equal(jobLocation(openings[0]), 'Kaprunerstraße 50, 5671 Bruck an der Glocknerstraße');
  assert.deepEqual(filterJobs(openings, { query: 'Jause' }), [openings[1]]);
  for (const query of ['MM07G', 'Nüziders', 'Wien', 'Favoritenstrasse', 'Leichtfried', 'Kassa 40', 'Std']) {
    assert.deepEqual(filterJobs(openings, { query }), [], query);
  }
  assert.equal(suggestJobQuery(openings, 'Thaliastrass'), undefined);
});

await test('removing weekly hours tidies nearby punctuation and keeps the rest of the title', () => {
  const openings = normalizeJobs([
    { title: 'Service, Kassa, 20 Std./Wo, Frühdienst 6–10 Uhr' },
    { title: 'Verkäufer (m/w/d) (20–30 Std./Wo)' },
    { title: 'Mitarbeiter Kassa (20 Std./Wo, Frühdienst)' },
    { title: 'Mitarbeiter Kassa (Frühdienst, 20 Std./Wo)' },
    { title: 'Reinigungskraft 20–30 Std./Wo (m/w/d)' },
    { title: 'Feinkost - 30 Std./Wo - 4-Tage-Woche möglich' },
    { title: '20 Std./Wo, Mitarbeiter (m/w/d)' },
    { title: 'Koch 38,5 Std./Wo für Produktionsküche' },
    { title: 'Verkäufer (m/w/d), 30-3805 Std./Wo' },
    { title: 'Reinigungskraft (m/w/d) Geringfügig Std./Wo' },
  ]);
  assert.deepEqual(openings.map(job => job.title), [
    'Service, Kassa, Frühdienst 6–10 Uhr',
    'Verkäufer (m/w/d)',
    'Mitarbeiter Kassa (Frühdienst)',
    'Mitarbeiter Kassa (Frühdienst)',
    'Reinigungskraft (m/w/d)',
    'Feinkost - 4-Tage-Woche möglich',
    'Mitarbeiter (m/w/d)',
    'Koch für Produktionsküche',
    'Verkäufer (m/w/d)',
    'Reinigungskraft (m/w/d)',
  ]);
});

await test('a geringfügig listing can move the label and any attached workdays to the schedule', () => {
  const openings = normalizeJobs([
    { title: 'Mitarbeiter Feinkost (Brot, Käse & Fisch) (m/w/d), Geringfügig Samstag, IM52', location: 'Wien' },
    { title: 'Mitarbeiter Backshop (m/w/d), Geringfügig Samstag oder Sonntag' },
    { title: 'Mitarbeiter Verkauf (m/w/d) geringfügig - Samstag - SPAR Andert Reidling', location: 'Reidling' },
    { title: 'Mitarbeiter Kassa Samstag (m/w/d)' },
    { title: 'Mitarbeiter Verkauf Samstag (m/w/d) Geringfügig', employmentType: 'Geringfügig' },
    { title: 'Geringfügig: Mitarbeiter:in Kassa' },
    { title: 'Geringfügig: Mitarbeiter Kassa, 9 Std./Wo' },
  ]);

  assert.deepEqual(openings.map(job => [job.title, job.weeklyHoursText]), [
    ['Mitarbeiter Feinkost (Brot, Käse & Fisch) (m/w/d)', 'Geringfügig Samstag'],
    ['Mitarbeiter Backshop (m/w/d)', 'Geringfügig Samstag oder Sonntag'],
    ['Mitarbeiter Verkauf (m/w/d)', 'geringfügig - Samstag'],
    ['Mitarbeiter Kassa Samstag (m/w/d)', null],
    ['Mitarbeiter Verkauf Samstag (m/w/d)', 'Geringfügig'],
    ['Mitarbeiter:in Kassa', 'Geringfügig'],
    ['Mitarbeiter Kassa', '9 Std./Wo, Geringfügig'],
  ]);
  assert.deepEqual(filterJobs(openings, { query: 'Backshop Samstag' }), []);
  assert.deepEqual(filterJobs(openings, { query: 'Verkauf Geringfügig' }), []);
  assert.deepEqual(filterJobs(openings, { query: 'Verkauf Samstag' }), [openings[4]]);
});

await test('employment labels move to the schedule and remain available through the employment filter', () => {
  const openings = normalizeJobs([
    { title: 'Mitarbeiter Verkauf Feinkost (m/w/d) - Teilzeit bis Vollzeit - SPAR Unfried Leobendorf',
      location: 'Leobendorf', employmentType: 'Vollzeit/Teilzeit' },
    { title: 'Verkäufer im Fleischbereich (m/w/d) Teilzeit/Vollzeit', employmentType: 'Vollzeit/Teilzeit' },
    { title: 'Bäcker im Verkauf (m/w/d), Vollzeit, IM23', location: 'Wien', employmentType: 'Vollzeit' },
    { title: 'Mitarbeiter Kassa (m/w/d), Teilzeit', employmentType: 'Teilzeit' },
    { title: 'Verkäufer:in für den Fleisch- und Fischbereich, Vollzeit, 38,5 Std./Wo', employmentType: 'Vollzeit' },
  ]);
  assert.deepEqual(openings.map(job => [job.title, job.weeklyHoursText]), [
    ['Mitarbeiter Verkauf Feinkost (m/w/d)', 'Teilzeit bis Vollzeit'],
    ['Verkäufer im Fleischbereich (m/w/d)', 'Teilzeit/Vollzeit'],
    ['Bäcker im Verkauf (m/w/d)', 'Vollzeit'],
    ['Mitarbeiter Kassa (m/w/d)', 'Teilzeit'],
    ['Verkäufer:in für den Fleisch- und Fischbereich', '38,5 Std./Wo, Vollzeit'],
  ]);
  assert.deepEqual(filterJobs(openings, { query: 'Vollzeit' }), []);
  assert.deepEqual(filterJobs(openings, { workingHours: ['Teilzeit'] }), [openings[0], openings[1], openings[3]]);
});

await test('unsolicited application titles keep their place visible and searchable', () => {
  const [central, shop] = normalizeJobs([
    { title: 'Initiativbewerbung Hauptzentrale Salzburg', location: 'Salzburg' },
    { title: 'Initiativbewerbung (m/w/d) - 5440 Golling', location: 'Golling' },
  ]);
  assert.equal(central.title, 'Initiativbewerbung Hauptzentrale Salzburg');
  assert.equal(shop.title, 'Initiativbewerbung (m/w/d) - 5440 Golling');
  assert.deepEqual(filterJobs([central, shop], { query: 'Golling' }), [shop]);
});

await test('map sites prefer a shared unit address and fall back to an unambiguous location', () => {
  const fallback = { location: 'Ottakring' };
  assert.equal(siteLocation([jobs[0], fallback]), 'Beispielstraße');
  assert.equal(siteLocation([fallback, { ...fallback, unit: { address: null } }]), 'Ottakring');
  assert.equal(siteLocation([fallback, { location: 'Hernals' }]), undefined);
  assert.equal(siteLocation([jobs[0], { ...fallback, unit: { address: 'Andere Straße' } }]), undefined);
  assert.equal(siteLocation([{}]), undefined);
});

await test('radius search excludes distant jobs and jobs without coordinates', () => {
  assert.deepEqual(filterJobs(jobs, { center: vienna, radiusKm: 30 }), [jobs[0]]);
  assert.deepEqual(filterJobs(jobs, { center: vienna, radiusKm: 200 }), jobs.slice(0, 2));
});

await test('jobs without a radius search are sorted by numeric ID, highest first', () => {
  const openings = normalizeJobs([{ id: 9 }, { id: 100 }, { id: 20 }]);
  assert.deepEqual(filterJobs(openings, {}), [openings[1], openings[2], openings[0]]);
});

await test('radius results are closest first, with higher job IDs first at equal distance', () => {
  const nearby = normalizeJobs([
    { id: 100, unit: { coordinates: [48.3, 16.37] } },
    { id: 9, unit: { coordinates: vienna } },
    { id: 80, unit: { coordinates: [48.24, 16.37] } },
    { id: 20, unit: { coordinates: vienna } },
  ]);
  assert.deepEqual(filterJobs(nearby, { center: vienna, radiusKm: 30 }),
    [nearby[3], nearby[1], nearby[2], nearby[0]]);
});

await test('the map view uses SPAR site coordinates and excludes unmapped jobs', () => {
  assert.deepEqual(filterJobsInMapView(jobs, ([lat]) => lat >= 48), [jobs[0]]);
  assert.deepEqual(filterJobsInMapView(jobs, ([lat]) => lat < 48), [jobs[1]]);
  assert.deepEqual(filterJobsInMapView(jobs, () => true), jobs.slice(0, 2));
  assert.deepEqual(filterJobsInMapView(jobs, () => false), []);
});

await test('the map view narrows existing filters without changing nearest-first order', () => {
  const nearby = normalizeJobs([
    { jobField: 'Verkauf', unit: { coordinates: [48.3, 16.37] } },
    { jobField: 'Verkauf', unit: { coordinates: vienna } },
    { jobField: 'Gastronomie', unit: { coordinates: vienna } },
    { jobField: 'Verkauf', unit: { coordinates: [48.24, 16.37] } },
  ]);
  const matches = filterJobs(nearby, { fields: ['Verkauf'], center: vienna, radiusKm: 30 });
  assert.deepEqual(filterJobsInMapView(matches, ([lat]) => lat < 48.25), [nearby[1], nearby[3]]);
});

await test('job category filters match any selected category and combine with working hours', () => {
  const categorized = normalizeJobs([
    { jobField: 'Verkauf', employmentType: 'Teilzeit' },
    { jobField: 'Gastronomie', employmentType: 'Teilzeit' },
    { jobField: 'Verkauf', employmentType: 'Vollzeit' },
    { jobField: 'Lehrlinge', employmentType: 'Teilzeit' },
    {},
  ]);
  const fields = ['Verkauf', 'Gastronomie'];
  assert.deepEqual(filterJobs(categorized, { fields }), categorized.slice(0, 3));
  assert.deepEqual(filterJobs(categorized, { fields, workingHours: ['Teilzeit'] }), categorized.slice(0, 2));
  assert.deepEqual(filterJobs(categorized, { fields: [] }), categorized);
});

await test('organisation filters match any selected type and include missing types as unknown', () => {
  const openings = normalizeJobs([
    { jobField: 'Verkauf', unit: { orgType: 'SPAR' } },
    { jobField: 'Verkauf', unit: { orgType: 'INTERSPAR' } },
    { jobField: 'Verkauf', unit: { orgType: null } },
    { jobField: 'Gastronomie', unit: { name: 'SPAR' } },
  ]);
  assert.deepEqual(openings.map(job => job.orgType), ['SPAR', 'INTERSPAR', UNKNOWN_ORG_TYPE, UNKNOWN_ORG_TYPE]);
  assert.deepEqual(filterJobs(openings, { orgTypes: [UNKNOWN_ORG_TYPE] }), openings.slice(2));
  assert.deepEqual(filterJobs(openings, { orgTypes: ['SPAR', 'INTERSPAR'] }), openings.slice(0, 2));
  assert.deepEqual(filterJobs(openings, { orgTypes: ['SPAR', UNKNOWN_ORG_TYPE], fields: ['Verkauf'] }), [openings[0], openings[2]]);
  assert.deepEqual(filterJobs(openings, { orgTypes: [] }), openings);
});

await test('working hours match any selected option and expand Geringfügig-Vollzeit to all three', () => {
  const scheduled = normalizeJobs([
    { employmentType: 'Geringfügig-Vollzeit' },
    { employmentType: 'Vollzeit/Teilzeit' },
    { employmentType: 'Teilzeit' },
    { employmentType: 'Vollzeit' },
    {},
  ]);
  assert.deepEqual(scheduled[0].times, ['Geringfügig-Vollzeit']);
  assert.deepEqual(scheduled[0].workingHours, ['Geringfügig', 'Teilzeit', 'Vollzeit']);
  assert.deepEqual(filterJobs(scheduled, { workingHours: ['Geringfügig'] }), [scheduled[0]]);
  assert.deepEqual(filterJobs(scheduled, { workingHours: ['Teilzeit'] }), scheduled.slice(0, 3));
  assert.deepEqual(filterJobs(scheduled, { workingHours: ['Vollzeit'] }), [scheduled[0], scheduled[1], scheduled[3]]);
  const workingHours = ['Geringfügig', 'Teilzeit'];
  assert.deepEqual(filterJobs(scheduled, { workingHours }), scheduled.slice(0, 3));
  assert.deepEqual(filterJobs(scheduled, { workingHours: [] }), scheduled);
});

await test('site grouping falls back to coordinates without unit IDs and skips unmapped jobs', () => {
  const extra = normalizeJobs([{ title: 'Lager', unit: { coordinates: [...vienna] } }])[0];
  const sites = groupSites([...jobs, extra]);
  assert.equal(sites.size, 2);
  const key = jobs[0].siteKey;
  assert.ok(key);
  assert.deepEqual(sites.get(key), { pair: vienna, jobs: [jobs[0], extra] });
  assert.equal(jobs[2].siteKey, null);
});

await test('site grouping keeps different units separate when the company is missing', () => {
  const restaurant = { id: 12, address: 'Beispielstraße', coordinates: vienna };
  /** @type {import('../jobs.js').JobUnit} */
  const shop = { id: 34, address: 'Beispielstrasse', coordinates: [...vienna] };
  const [cook, sales, waiter] = normalizeJobs([
    { title: 'Koch', unit: restaurant },
    { title: 'Verkauf', unit: shop },
    { title: 'Service', unit: restaurant },
  ]);

  const sites = groupSites([cook, sales, waiter]);
  assert.equal(sites.size, 2);
  assert.ok(cook.siteKey && sales.siteKey);
  assert.deepEqual(sites.get(cook.siteKey)?.jobs, [cook, waiter]);
  assert.deepEqual(sites.get(sales.siteKey)?.jobs, [sales]);
});

await test('site grouping uses coordinates and company regardless of the address spelling', () => {
  const shop = { id: 12, orgType: 'Maximarkt', address: 'Beispielstraße 1, 1160 Wien', coordinates: vienna };
  const [sales, cook, logistics, office] = normalizeJobs([
    { title: 'Verkauf', unit: shop },
    { title: 'Koch', unit: { ...shop, id: 34, address: 'Beispiel Strasse 1, 1160 Wien', coordinates: [...vienna] } },
    { title: 'Lager', unit: { ...shop, id: 56, orgType: 'SPAR' } },
    { title: 'Büro', unit: { ...shop, id: 78, coordinates: [48.209, 16.374] } },
  ]);

  const sites = groupSites([sales, cook, logistics, office]);
  assert.equal(sites.size, 3);
  assert.ok(sales.siteKey);
  assert.deepEqual(sites.get(sales.siteKey)?.jobs, [sales, cook]);
  assert.notEqual(logistics.siteKey, sales.siteKey);
  assert.notEqual(office.siteKey, sales.siteKey);
});

await test('jobs without coordinates use a unique mapped address for the same company', () => {
  const shop = { id: 12, orgType: 'Maximarkt', address: 'Beispielstraße 1, 1160 Wien', coordinates: vienna };
  const department = { id: 34, orgType: shop.orgType, address: 'Beispielstrasse 1,1160 Wien' };
  const [cook, sales, otherCompany, unknownAddress] = normalizeJobs([
    { title: 'Koch', unit: department },
    { title: 'Verkauf', unit: shop },
    { title: 'Lager', unit: { ...department, orgType: 'SPAR' } },
    { title: 'Büro', unit: { ...department, address: 'Andere Straße 2, 1160 Wien' } },
  ]);

  assert.ok(sales.siteKey);
  assert.deepEqual(groupSites([cook, sales]).get(sales.siteKey)?.jobs, [cook, sales]);
  assert.deepEqual(filterJobsInMapView([cook], pair => pair === vienna), [cook]);
  assert.equal(otherCompany.siteKey, null);
  assert.equal(unknownAddress.siteKey, null);

  const [ambiguous] = normalizeJobs([
    { unit: department },
    { unit: shop },
    { unit: { ...shop, coordinates: [48.209, 16.374] } },
  ]);
  assert.equal(ambiguous.siteKey, null);
});

await test('site previews group matching categories and hours before limiting to four rows', () => {
  const gastronomy = { jobField: 'Gastronomie', employmentType: 'Vollzeit' };
  const hidden = { jobField: 'IT', employmentType: 'Teilzeit' };
  const openings = normalizeJobs([
    gastronomy,
    { ...gastronomy, employmentType: 'Teilzeit' },
    { jobField: 'Verkauf', employmentType: 'Vollzeit / Teilzeit' },
    { jobField: 'Lager' },
    hidden,
    gastronomy,
    { jobField: 'Verkauf', employmentType: 'Teilzeit / Vollzeit' },
    hidden,
  ]);
  assert.deepEqual(summarizeSiteJobs(openings), {
    rows: [
      { field: 'Gastronomie', times: ['Vollzeit'], count: 2 },
      { field: 'Gastronomie', times: ['Teilzeit'], count: 1 },
      { field: 'Verkauf', times: ['Vollzeit', 'Teilzeit'], count: 2 },
      { field: 'Lager', times: [], count: 1 },
    ],
    remaining: 2,
  });
});
