# SPAR job data maintenance

When asked to refresh and maintain job data:

1. From the repository root, run `uv run update-spar-jobs update -v`. If the refresh fails, report it and stop rather than maintaining the old snapshot.
2. Run `uv run update-spar-jobs maintain -v` and review the unresolved units.
3. If asked to fix missing or wrong map pins, follow [the address corrections guide](docs/address-corrections.md). Verify the site by unit ID, record the source in `data/spar_address_corrections.json`, and leave unverifiable pins unresolved.
4. After adding corrections, regenerate and verify the snapshot as described in the guide. Review the diff and report what changed and what remains unresolved. Do not hand-edit `frontend/spar_jobs_final.json`.

Always run the updater through `uv`. If `uv` is not on `PATH`, locate the executable or report that it is unavailable. Use `-v` for follow-up maintenance runs too, including `uv run update-spar-jobs maintain --max-requests 0 -v`.

For a correction-only request, use the existing snapshot and start with step 3. Leave changes uncommitted unless asked to commit.
