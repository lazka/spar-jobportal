# SPAR job portal frontend

The portal is a static bilingual site. There is no frontend build step.

## Run locally

From `frontend/`, run:

```sh
npm run dev
```

The script uses `python3`. You can also start the server directly:

```sh
# macOS / Linux
python3 -m http.server 8000 --bind 127.0.0.1
# Windows
py -3 -m http.server 8000 --bind 127.0.0.1
```

Open <http://127.0.0.1:8000/>. No `npm install` is needed. Serve the site over HTTP rather than opening `index.html` directly: the browser loads JavaScript modules and fetches `spar_jobs_final.json`.

## Static hosting

Publish `index.html`, `favicon.svg`, `styles.css`, the top-level JavaScript modules, `spar_jobs_final.json`, both `bundeslaender*.txt` files, and the `fonts/` and `vendor/` directories. Include the [root `LICENSE`](../LICENSE) alongside them. No npm install is needed on the host. All JavaScript, CSS, fonts, and library images are served from the same origin. The site still uses basemap.at map tiles and sends place searches to Nominatim. The QR library is loaded locally when the share dialog opens.

The state borders use the [BEV administrative boundaries dated 1 April 2026](https://doi.org/10.48677/2d7b8f24-deb9-42eb-82f2-c7c1c7ff7075), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The cadastral polygons were dissolved by state (`BL`), simplified to a 250 m tolerance for the overview and 20 m for the detail layer, then converted to boundary lines. The lines were reprojected from EPSG:31287 to WGS84 and stored as one [encoded polyline](https://developers.google.com/maps/documentation/utilities/polylinealgorithm) per line, at four decimal places instead of five. The detail file loads on demand at zoom 11 and above.

The job snapshot is generated separately; see [Updating job data](job-data.md#updating-job-data). The footer shows how long ago the snapshot was written, with the exact Austrian local time on hover.

### GitHub Pages

In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. The [GitHub Pages workflow](../.github/workflows/pages.yml) refreshes the jobs daily at 06:17, 10:17, 14:17, and 18:17 Vienna time. It also refreshes on pushes to `main` or when run manually from **Actions** on `main`. It deploys the refreshed snapshot as part of the Pages artifact without committing it back to the repository.

Pull requests package the checked-in snapshot without contacting SPAR or deploying. Production runs use `update`, not location maintenance. If refreshing the snapshot fails, the workflow stops before deployment and the currently published site stays online.

## Source layout

- `index.html` and `styles.css`: markup and styling. See the [SPAR Careers style guide](style-guide.md).
- `app.js` and `dom.js`: UI state, event handling, and shared DOM helpers.
- `i18n.js` and `translations.js`: German and English UI strings and the saved language preference. Update both languages together when changing UI copy, and update any test expectations for that copy. Original SPAR job titles, addresses, and free-text details are not translated.
- `jobs.js` and `job-list.js`: dataset loading, filtering, distances, job cards, and pagination.
- `map.js` and `place-search.js`: map layers, clusters, popups, and Nominatim search.
- `job-share.js`: copyable official posting links and QR codes.
- `fonts/`: self-hosted [Be Vietnam Pro](https://github.com/google/fonts/tree/main/ofl/bevietnampro), under the SIL Open Font License.

## Development checks

From `frontend/`, with Node.js 22.12 or newer:

```sh
npm ci
npm run lint
npm test
npm run vendor:check
```

Oxlint checks the JavaScript and tests using `tsconfig.json` without emitting any files. `vendor:check` verifies that the checked-in browser assets match the installed packages.

## Updating browser libraries

`vendor/` contains the browser files and licenses for Leaflet, Leaflet.markercluster, i18next, and uqr. After updating a pinned dependency in `package.json` and `package-lock.json`, run `npm run vendor` to refresh the checked-in assets. Keep any new asset paths in sync with `index.html` and remove obsolete files from `vendor/`.
