import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestJobQuery } from '../job-search.js';
import { filterJobs, normalizeJobs } from '../jobs.js';

const jobs = normalizeJobs([
  {
    title: 'Verkäufer:in in der Thaliastraße',
    location: 'Ottakring',
    jobField: 'Verkauf',
    employmentType: 'Vollzeit / Teilzeit',
    unit: { address: 'Beispielstraße', name: 'INTERSPAR' }
  }
]);

await test('title search matches accents and ß and combines with dropdown filters', () => {
  const filters = { query: '  THALIASTRASSE verkaufer  ', fields: ['Verkauf'], workingHours: ['Teilzeit'] };
  assert.deepEqual(filterJobs(jobs, filters), [jobs[0]]);
  assert.deepEqual(filterJobs(jobs, { ...filters, workingHours: ['Geringfügig'] }), []);
  assert.deepEqual(filterJobs(jobs, { ...filters, query: 'verkaufer fehlt' }), []);
});

await test('title search treats hyphens as word separators and accepts spelled-out umlauts', () => {
  const openings = normalizeJobs([
    { title: 'LKW Fahrer' },
    { title: 'LKW-Fahrer für Wien' },
    { title: 'Tiefkühl-Kommissionierer' },
    { title: 'Verkäufer Käse' },
    { title: 'Bäcker' },
    { title: 'Baecker in der Produktion' },
    { title: 'Mitarbeiter Neukundenservice' }
  ]);
  assert.deepEqual(filterJobs(openings, { query: 'LKW-Fahrer' }), openings.slice(0, 2));
  assert.deepEqual(filterJobs(openings, { query: 'LKW‑Fahrer' }), openings.slice(0, 2));
  assert.deepEqual(filterJobs(openings, { query: 'Tiefkuehl Kommissionierer' }), [openings[2]]);
  assert.deepEqual(filterJobs(openings, { query: 'Verkaeuferin Kaese' }), [openings[3]]);
  assert.deepEqual(filterJobs(openings, { query: 'Baecker' }), openings.slice(4, 6));
  assert.deepEqual(filterJobs(openings, { query: 'Bäcker' }), openings.slice(4, 6));
  assert.deepEqual(filterJobs(openings, { query: 'Kaese' }), [openings[3]]);
  assert.deepEqual(filterJobs(openings, { query: 'Nekundenservice' }), []);
  assert.equal(suggestJobQuery(openings, 'Tiefkuehl-Kommissonierer'), 'Tiefkuehl-Kommissionierer');
});

await test('title search matches feminine forms with or without a gender colon', () => {
  const openings = normalizeJobs([
    { title: 'Lehre Tischler:in' },
    { title: 'Tischlerin in der Produktion' },
    { title: 'Tischler:innen für den Verkauf' },
    { title: 'Tischler:initiative' }
  ]);
  assert.deepEqual(filterJobs(openings, { query: 'tischlerin lehre' }), [openings[0]]);
  assert.deepEqual(filterJobs(openings, { query: 'tischler:in produktion' }), [openings[1]]);
  assert.deepEqual(filterJobs(openings, { query: 'tischlerinnen verkauf' }), [openings[2]]);
  assert.deepEqual(filterJobs(openings, { query: 'tischlerinitiative' }), []);
});

await test('a gendered title teaches the search a role even when filters hide that title', () => {
  const openings = normalizeJobs([
    { title: 'Restaurantleiter:in', jobField: 'Gastronomie' },
    { title: 'Restaurantleiter', jobField: 'Verkauf' },
    { title: 'Mitarbeiter Restaurantleiterteam', jobField: 'Verkauf' },
    { title: 'Mitarbeiter Berl', jobField: 'Verkauf' }
  ]);
  const eligible = filterJobs(openings, { fields: ['Verkauf'] });
  assert.deepEqual(filterJobs(eligible, { query: 'restaurantleiterin' }), [openings[1]]);
  assert.deepEqual(filterJobs(eligible, { query: 'restaurantleiterinnen' }), [openings[1]]);
  assert.deepEqual(filterJobs(eligible, { query: 'Berlin' }), []);
});

await test('Bäckerin matches baker roles regardless of gendered wording', () => {
  const openings = normalizeJobs([
    { title: 'Bäcker für Aufbacken und Veredelung' },
    { title: 'Lehre Bäcker:in' },
    { title: 'Bäckerin in der Produktion' },
    { title: 'Bäcker:innen für den Verkauf' },
    { title: 'Mitarbeiter Bäckerei' }
  ]);
  for (const query of ['Bäckerin', 'Bäckerinnen', 'Bäcker:innen']) {
    assert.deepEqual(filterJobs(openings, { query }), openings.slice(0, 4), query);
  }
  assert.deepEqual(filterJobs(openings, { query: 'bäckerin lehre' }), [openings[1]]);
});

await test('Verkäuferin matches the same sales role regardless of gendered wording', () => {
  const openings = normalizeJobs([
    { title: 'Verkäufer Feinkost' },
    { title: 'Verkäufer:in Trockensortiment' },
    { title: 'Verkäuferinnen Obst und Gemüse' },
    { title: 'Mitarbeiter Verkauf Feinkost' }
  ]);
  for (const query of ['verkäuferin', 'verkäuferinnen', 'verkäufer:innen']) {
    assert.deepEqual(filterJobs(openings, { query }), openings, query);
  }
  assert.deepEqual(filterJobs(openings, { query: 'verkäuferin feinkost' }), [openings[0], openings[3]]);
});

await test('sales staff synonyms match Verkäufer and Mitarbeiter Verkauf without expanding to other roles', () => {
  const openings = normalizeJobs([
    { title: 'Verkäufer Feinkost' },
    { title: 'Mitarbeiter:in Verkauf Feinkost' },
    { title: 'Mitarbeiter Verkauf Obst & Gemüse' },
    { title: 'Abteilungsleitung Verkauf Feinkost' },
    { title: 'Mitarbeiter Einkauf Feinkost' }
  ]);
  for (const query of ['Verkäufer', 'Verkaeufer', 'Verkaufskraft', 'Verkaufskräfte', 'Verkaufsmitarbeiter', 'Verkaufsmitarbeiter:in']) {
    assert.deepEqual(filterJobs(openings, { query }), openings.slice(0, 3), query);
  }
  assert.deepEqual(filterJobs(openings, { query: 'Verkäufer Feinkost' }), openings.slice(0, 2));
  assert.deepEqual(filterJobs(openings, { query: 'verkaufskraft feinkost' }), openings.slice(0, 2));
});

await test('title search treats standalone und and ampersand as equivalent', () => {
  const openings = normalizeJobs([
    { title: 'Verkäufer Obst und Gemüse' },
    { title: 'Mitarbeiter Verkauf Obst & Gemüse' },
    { title: 'Abteilungsleitung Obst & Gemüse' },
    { title: 'Verkäufer Obst Gemüse Kundenservice' }
  ]);
  for (const conjunction of ['und', '&']) {
    assert.deepEqual(filterJobs(openings, { query: `Obst ${conjunction} Gemüse` }), openings.slice(0, 3));
    assert.deepEqual(filterJobs(openings, { query: `Verkäufer Obst ${conjunction} Gemüse` }), openings.slice(0, 2));
  }
});

await test('LKW driver synonyms only apply to queries that also contain LKW', () => {
  const openings = normalizeJobs([
    { title: 'LKW Fahrer' },
    { title: 'LKW-Lenker:in' },
    { title: 'Staplerfahrer im LKW-Lager' },
    { title: 'Stapler-Lenker im Lager' },
    { title: 'PKW Fahrer' }
  ]);
  assert.deepEqual(filterJobs(openings, { query: 'LKW-Lenker' }), openings.slice(0, 2));
  assert.deepEqual(filterJobs(openings, { query: 'LKW Fahrerin' }), openings.slice(0, 2));
  assert.deepEqual(filterJobs(openings, { query: 'Lenker' }), [openings[1], openings[3]]);
  assert.equal(suggestJobQuery(openings, 'LKW-Lenker'), undefined);
});

await test('Konditorin and Bereichsleiterin work without a colon-form title in the dataset', () => {
  const openings = normalizeJobs([
    { title: 'Lehrling Konditor' },
    { title: 'Konditor' },
    { title: 'Bereichsleiter Obst & Gemüse' },
    { title: 'Abteilungsleiter Obst & Gemüse' }
  ]);
  assert.deepEqual(filterJobs(openings, { query: 'konditorin' }), openings.slice(0, 2));
  assert.deepEqual(filterJobs(openings, { query: 'bereichsleiterin gemüse' }), [openings[2]]);
  assert.deepEqual(filterJobs(openings, { query: 'bereichsleitung gemüse' }), [openings[2]]);
});

await test('generic leadership queries find leadership titles across departments', () => {
  const openings = normalizeJobs([
    { title: 'Bereichsleiter Feinkost' },
    { title: 'Abteilungsleitung Feinkost' },
    { title: 'Teamleiterin Logistik' },
    { title: 'Projektleiter Bau' },
    { title: 'Verkäufer Feinkost' },
    { title: 'Reisebegleiter' }
  ]);
  assert.deepEqual(filterJobs(openings, { query: 'leitung' }), openings.slice(0, 4));
  assert.deepEqual(filterJobs(openings, { query: 'leiterin' }), openings.slice(0, 4));
  assert.deepEqual(filterJobs(openings, { query: 'leitung feinkost' }), openings.slice(0, 2));
  assert.deepEqual(filterJobs(openings, { query: 'bereichsleitung' }), [openings[0]]);
});

await test('apprenticeship synonyms match in both directions and still require other search terms', () => {
  const openings = normalizeJobs([
    { title: 'Lehrling Einzelhandel Schwerpunkt Feinkost' },
    { title: 'Lehre Bäcker:in' },
    { title: 'Doppellehre Einzelhandel TANN Feinkost & Großhandel' },
    { title: 'Lehrstelle Lebensmitteltechnik' },
    { title: 'Azubi Lebensmittelhandel' },
    { title: 'Abteilungsleitung Feinkost in Ausbildung' }
  ]);
  for (const query of ['Lehre', 'Lehrstelle', 'Lehrling', 'Lehrlinge', 'Azubi', 'Azubis']) {
    assert.deepEqual(filterJobs(openings, { query }), openings.slice(0, 5), query);
  }
  assert.deepEqual(filterJobs(openings, { query: 'lehre feinkost' }), [openings[0], openings[2]]);
  assert.deepEqual(filterJobs(openings, { query: 'ausbildung' }), [openings[5]]);
  assert.deepEqual(filterJobs(openings, { query: 'doppellehre' }), [openings[2]]);
});

await test('checkout synonyms match Austrian and German job titles, including compounds', () => {
  const openings = normalizeJobs([
    { title: 'Mitarbeiter Kassa' },
    { title: 'Kassierer:in' },
    { title: 'Kassakraft' },
    { title: 'Kassenkraft' },
    { title: 'Kassenaufsicht Stv.' },
    { title: 'Mitarbeiter Feinkost' }
  ]);
  for (const query of ['Kassa', 'Kasse', 'Kassierer:in', 'Kassakraft', 'Kassakräfte',
    'Kassenkraft', 'Kassenkräfte', 'Kassenaufsicht']) {
    assert.deepEqual(filterJobs(openings, { query }), openings.slice(0, 5), query);
  }
});

await test('kitchen helper and dishwashing synonyms keep the two roles separate', () => {
  const openings = normalizeJobs([
    { title: 'Küchengehilfe' },
    { title: 'Küchenhilfe' },
    { title: 'Abwäscher' },
    { title: 'Spülerin' },
    { title: 'Koch' }
  ]);
  for (const query of ['Küchenhilfe', 'Küchengehilfe', 'Kuechengehilfin']) {
    assert.deepEqual(filterJobs(openings, { query }), openings.slice(0, 2), query);
  }
  for (const query of ['Spüler', 'Spuelerin', 'Abwäscherin']) {
    assert.deepEqual(filterJobs(openings, { query }), openings.slice(2, 4), query);
  }
});

await test('role synonyms require all terms and keep job roles distinct', () => {
  const openings = normalizeJobs([
    { title: 'Stellvertretende Filialleitung' },
    { title: 'Stv. Marktleitung' },
    { title: 'Filialleitung' },
    { title: 'Abteilungsleitung Feinkost' },
    { title: 'Abteilungsleiterin Verkauf Non Food' },
    { title: 'Verkäufer Feinkost' },
    { title: 'Metzger Fleisch- und Wurstabteilung' },
    { title: 'Fleischer' },
    { title: 'Koch' },
    { title: 'Küchenhilfe' },
    { title: 'Fleischhacker:in' },
    { title: 'Fleischhackerinnen' }
  ]);
  const butcherOpenings = [...openings.slice(6, 8), ...openings.slice(10)];
  const queries = {
    'Stv. Filialleiter:in': openings.slice(0, 2),
    'stellvertretend Marktleitung': openings.slice(0, 2),
    Abteilungsleitung: openings.slice(3, 5),
    'Abteilungsleiter:in Feinkost': [openings[3]],
    'Fleischhauer:in': butcherOpenings,
    Fleischhacker: butcherOpenings,
    'Fleischhacker:in': butcherOpenings,
    Fleischhackerin: butcherOpenings,
    Fleischhackerinnen: butcherOpenings,
    Köchin: [openings[8]]
  };
  for (const [query, expected] of Object.entries(queries)) {
    assert.deepEqual(filterJobs(openings, { query }), expected, query);
  }
});

await test('butcher synonyms include meat processing jobs and apprenticeships', () => {
  const openings = normalizeJobs([
    { title: 'Fleischer' },
    { title: 'Fleischverarbeiter (w/m/d) 38,5 Std./Wo' },
    { title: 'Fleischverarbeiter:in' },
    { title: 'Fleischverarbeiterinnen' },
    { title: 'Lehrling TANN Fleischverarbeitung (m/w/d)' },
    { title: 'Lehrling Einzelhandel Feinkost' },
    { title: 'Mitarbeiter Fleisch- und Wurstabteilung' }
  ]);
  for (const query of ['Fleischer', 'Fleischverarbeiter', 'Fleischverarbeiter:in',
    'Fleischverarbeiterin', 'Fleischverarbeiterinnen', 'Fleischverarbeitung']) {
    assert.deepEqual(filterJobs(openings, { query }), openings.slice(0, 5), query);
  }
  assert.deepEqual(filterJobs(openings, { query: 'Lehre Fleischer' }), [openings[4]]);
});

await test('title search ignores locations, work hours, site details, and category labels', () => {
  for (const query of ['Ottakring', 'Teilzeit', 'Beispielstraße', 'Interspar', 'Retail sales']) {
    assert.deepEqual(filterJobs(jobs, { query }), [], query);
  }
  assert.deepEqual(filterJobs(jobs, { query: 'Beispielstraße verkaufer' }), []);
  assert.deepEqual(filterJobs(jobs, { query: 'Verkauf' }), [jobs[0]]);
});

await test('typo suggestions fix single edits and preserve the other search terms', () => {
  const openings = normalizeJobs([
    { title: 'Lehrling Einzelhandel Feinkost (m/w/d) in Linz' },
    { title: 'Lehre Bäcker:in' },
    { title: 'Mitarbeiter Kassa' }
  ]);
  for (const query of ['feinkostt', 'feinost', 'feinmost', 'feinkots']) {
    assert.equal(suggestJobQuery(openings, query), 'Feinkost', query);
  }
  assert.equal(suggestJobQuery(openings, 'lehre feinkots'), 'lehre Feinkost');
  assert.equal(suggestJobQuery(openings, 'Bäker'), 'Bäcker');
  for (const query of ['lehre', 'Kasse', 'fein', 'bach', 'lnz', 'linzz', 'feinkots kasee', 'kassa feinkots', '']) {
    assert.equal(suggestJobQuery(openings, query), undefined, query);
  }
});

await test('typo suggestions can correct a synonym that does not appear in job titles', () => {
  const openings = normalizeJobs([
    { title: 'Lehrling Feinkost', jobField: 'Lehrlinge' },
    { title: 'Lehre Systemgastronomie', jobField: 'Lehrlinge' },
    { title: 'Mitarbeiter Feinkost', jobField: 'Verkauf' },
    { title: 'LKW Fahrer', jobField: 'Lager' }
  ]);
  assert.equal(suggestJobQuery(openings, 'Azubii'), 'Azubi');
  assert.equal(suggestJobQuery(openings, 'Azubii Feinkost'), 'Azubi Feinkost');
  assert.deepEqual(filterJobs(openings, { query: 'Azubi Feinkost' }), [openings[0]]);
  assert.equal(suggestJobQuery(filterJobs(openings, { fields: ['Verkauf'] }), 'Azubii'), undefined);
  assert.equal(suggestJobQuery(openings, 'LKW-Lenkerr'), 'LKW-Lenker');
  assert.equal(suggestJobQuery(openings, 'Lenkerr'), undefined);
});

await test('correcting a typo can activate a synonym for another term', () => {
  const openings = normalizeJobs([{ title: 'LKW Fahrer' }, { title: 'Kassierer' }]);
  assert.equal(suggestJobQuery(openings, 'LKWW Lenker'), 'LKW Lenker');
  assert.equal(suggestJobQuery(openings, 'LWK-Lenker'), 'LKW-Lenker');
  assert.equal(suggestJobQuery(openings, 'Lenker LKWW'), 'Lenker LKW');
  assert.equal(suggestJobQuery(openings, 'LKWW Lenker Feinkost'), undefined);
  assert.deepEqual(filterJobs(openings, { query: 'LKW Lenker' }), [openings[0]]);
});

await test('typo suggestions prefer the correction found in more eligible listings and skip ties', () => {
  const openings = normalizeJobs([
    { title: 'Maler Maler', jobField: 'Handwerk' },
    { title: 'Makler', jobField: 'Verkauf' },
    { title: 'Maler im Team', jobField: 'Handwerk' }
  ]);
  assert.equal(suggestJobQuery(openings, 'Maler'), undefined);
  assert.equal(suggestJobQuery(openings.slice(0, 2), 'Makler'), undefined);
  assert.equal(suggestJobQuery(openings.slice(0, 2), 'Malker'), undefined);
  assert.equal(suggestJobQuery(openings, 'Malker'), 'Maler');
  assert.equal(suggestJobQuery(filterJobs(openings, { fields: ['Verkauf'] }), 'Malker'), 'Makler');
});
