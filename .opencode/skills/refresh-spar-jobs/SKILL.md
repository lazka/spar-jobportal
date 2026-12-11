---
name: Refresh SPAR Jobs
description: Refresh SPAR job listings and the shop catalogue, maintain and verify map pins, then commit the refresh when all locations are resolved. Also handles correction-only requests.
---

## Refresh and maintain

Run all updater commands from the repository root through `uv` with `-v`. If `uv` is missing from `PATH`, locate the executable or report that it is unavailable.

1. Run `uv run update-spar-jobs update -v`. If the refresh fails, report the failure and stop.
2. Run `uv run update-spar-jobs maintain -v` and review the unresolved units. If the request limit deferred lookups, run maintenance again with `--max-requests` set to the number of distinct deferred queries.
3. Investigate every unresolved unit and apply any verified corrections using the workflow below.
4. If any locations remain unresolved, stop before committing. Report each site's name, unit ID, and the evidence still needed, and ask the user for help verifying it. Leave the refreshed data and any verified corrections in the working tree.
5. When all locations are resolved, follow the pre-commit checks below.

## Resume a paused refresh

When the user provides evidence for an unresolved site, continue from the refreshed snapshot in the working tree. Verify the evidence, apply corrections, and rebuild or maintain as described below without fetching a new job batch. Check all remaining unresolved sites. If any still need evidence, ask for help again; otherwise, run the pre-commit checks and commit the pending refresh.

## Correct map pins

For a correction-only request, start with the existing snapshot.

1. Follow `docs/address-corrections.md` from the repository root. Verify the site by SPAR unit ID, record the source in `data/spar_address_corrections.json`, and leave unverifiable pins unresolved.
2. Run `uv run update-spar-jobs rebuild -v` for coordinate overrides or queries already in the cache. For a new geocoding query, run `uv run update-spar-jobs maintain -v`; it also rebuilds the snapshot.
3. Verify the corrected coordinates in the generated snapshot and check the pins in the local portal as described in the guide.

## Pre-commit checks

1. Verify that the generated snapshot has unique job IDs and coordinates for every listing.
2. Compare coordinates by unit ID against the previously committed snapshot. For each existing pin that moved, report the old and new locations and what explains the change. If a move cannot be explained or verified, stop before committing and ask for help.
3. Review the diff. If the refresh made no changes beyond the snapshot's `lastUpdated` timestamp, report that the dataset is already up to date and skip the commit. Include any catalogue, cache, and correction changes in this check.
4. Commit the refresh, including the shop catalogue, changed caches, address corrections, and regenerated snapshot. Stage only changes made for this refresh.

## Review and report

Do not hand-edit `frontend/spar_jobs_final.json`. Report how many listings were added or removed when refreshing, what was corrected, and the commit ID if committed. For correction-only requests, leave changes uncommitted unless asked to commit; if a correction cannot be verified, stop and ask for help before committing.
