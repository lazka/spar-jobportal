# Job data

## Updating job data

These commands require Python 3.11 or later. Run them from the repository root using uv.

### Refresh listings

```sh
uv run update-spar-jobs update
```

`update` saves the SPAR mobile v8 shop catalogue to `data/spar_shops.json`, then fetches the current listings from SPAR's public jobs API and regenerates `frontend/spar_jobs_final.json` using local location data. If the jobs API repeats a job ID, `update` restarts pagination once. A failed or incomplete jobs fetch leaves the previous frontend snapshot in place, even if the catalogue was refreshed. It doesn't fetch job detail pages or call Nominatim. Jobs for new units stay in the dataset with no coordinates. `maintain` does not rewrite `data/spar_shops.json`.

`update` also fetches SPAR's full store-finder listing once and matches `locationId` to `bnr` to include official shop-page URLs in the jobs snapshot. If the finder is unavailable, `update` reuses URLs from the previous snapshot where possible.

The updater uses HTTPX2 with HTTP/2 enabled and reuses the connection between requests to the jobs API.

The JSON contains `jobs` and a UTC `lastUpdated` timestamp. The timestamp records when the snapshot was written, not when individual SPAR listings changed. Maintenance also advances it when it changes the output.

### Maintain locations

```sh
uv run update-spar-jobs maintain
```

`maintain` uses the latest local job dataset. It checks a representative job's detail page for units missing a cached address or `orgType`, even if they already have coordinates. It uses the `Ort` field, not the free-text `Dienstort`, and does not overwrite cached details or manual corrections. Only units without coordinates are eligible for geocoding. Maintenance caches Nominatim results (including misses), rejects area- and street-level results, reports unresolved units and how many still lack `orgType`, and rebuilds the frontend JSON without refreshing the listings.

When caching details in `data/spar_unit_details.json`, maintenance also stores the listing's unit `name` when available. It derives `orgType` from the source listing's displayed job ID, if present, by removing the leading `ID` and trailing number (for example, `INTERSPAR` from `ID INTERSPAR 7905`). The frontend snapshot exports this listing-derived label as `unit.orgType`, or `null` if it isn't cached.

- See the [address corrections guide](address-corrections.md) for how to investigate a missing or wrong pin, record a correction, and verify it.
- By default, maintenance makes up to 10 new Nominatim queries per run, spaced more than 15 seconds apart. It is intended for occasional maintenance, not as part of the job refresh.

### Rebuild offline

```sh
uv run update-spar-jobs rebuild -v
```

`rebuild` is equivalent to `maintain --max-requests 0`. It reports unresolved units and applies local corrections and cached data to the existing snapshot without network requests. It writes the snapshot only if the data changes or the snapshot needs to be migrated from the older format.

### Logging

Both commands log HTTP failures to stderr with the request path and status. Add `--verbose` after `update` or `maintain` to also log each attempt, successful responses, and retry waits. Verbose maintenance shows detail lookup progress as `Unit details 1/149` (current lookup / total pending). Logs omit query strings, request headers, and response bodies.

## Mapping jobs to shops

[`spar_jobportal.shops.map_unit`](../spar_jobportal/shops.py) first separates the unit code from the place name, then decodes the branch number. It joins the [SPAR app shop catalogue](address-corrections.md#spar-shops-api) on `bnr`, without comparing addresses. The helper itself does not fetch data or change the job dataset.

In the final JSON, `unit.relatedShop` contains the catalogue `bnr`, original `shopType` string, and `pageUrl` (`null` when no shop page is known). `relatedShop` itself is `null` when there is no catalogue match. Online maintenance also fetches the catalogue and reuses shop URLs from the snapshot by `bnr`. An offline rebuild keeps the existing `relatedShop`.

## Python development

The Python implementation lives in [`spar_jobportal/`](../spar_jobportal/), and the caches are in [`data/`](../data/). Superseded scripts, exports, and reports are available in Git history.

Use [uv](https://docs.astral.sh/uv/) to install the development tools and run the checks from the repository root:

```sh
uv sync --locked
uv run --locked ruff check
uv run --locked ruff format --check
uv run --locked ty check
uv run --locked pytest
```

Pytest discovers tests in `tests/`.
