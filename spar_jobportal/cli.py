"""Refresh, maintain, or rebuild the SPAR jobs dataset."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from httpx2 import HTTPStatusError

from .http_client import PoliteOpener
from .locations import (
    coordinates,
    geocode,
    geocode_key,
    load_corrections,
    load_named_sites,
    resolve_unit,
    unit_query,
)
from .shops import fetch_shop_urls, fetch_shops, map_unit
from .spar import RepeatedJobError, fetch_jobs, fetch_site_details
from .storage import as_object, clean_text, read_object, save_json

ROOT = Path(__file__).resolve().parents[1]
ADDRESSES = ROOT / "data/spar_unit_details.json"
CORRECTIONS = ROOT / "data/spar_address_corrections.json"
GEOCODES = ROOT / "data/spar_nominatim_cache.json"
SHOPS_CACHE = ROOT / "data/spar_shops.json"
NAMED_SITES = ROOT / "data/spar_named_sites.json"
OUTPUT = ROOT / "frontend/spar_jobs_final.json"
LOGGER = logging.getLogger(__name__)


def has_unit_details(entry: dict[str, Any]) -> bool:
    address = entry.get("address")
    # An explicitly blank Ort was checked; a missing address still needs a lookup.
    return clean_text(entry.get("orgType")) is not None and (
        address == "" or clean_text(address) is not None
    )


def read_jobs_snapshot() -> tuple[list[dict[str, Any]], bool]:
    dataset = json.loads(OUTPUT.read_text(encoding="utf-8"))
    legacy = isinstance(dataset, list)
    jobs = dataset if legacy else as_object(dataset).get("jobs")
    if not isinstance(jobs, list) or not all(
        isinstance(job, dict) and "id" in job and isinstance(job.get("unit"), dict) for job in jobs
    ):
        raise ValueError(
            "Expected a frontend job dataset with a unit object per job. Run update first."
        )
    return jobs, legacy


def cached_shop_urls(jobs: list[dict[str, Any]]) -> dict[str, str]:
    urls = {}
    for job in jobs:
        related = as_object(job["unit"].get("relatedShop"))
        bnr = clean_text(related.get("bnr"))
        url = clean_text(related.get("pageUrl"))
        if bnr and url:
            urls[bnr] = url
    return urls


def update_shop_urls(opener: PoliteOpener) -> dict[str, str]:
    try:
        return fetch_shop_urls(opener)
    except (OSError, HTTPStatusError, ValueError) as error:
        LOGGER.warning("Store page lookup failed; reusing URLs from the jobs snapshot: %s", error)
        try:
            jobs, _ = read_jobs_snapshot()
        except (OSError, ValueError):
            return {}
        return cached_shop_urls(jobs)


def write_jobs(
    jobs: list[dict[str, Any]],
    addresses: dict[str, Any],
    corrections: dict[str, Any],
    geocodes: dict[str, Any],
    *,
    shops: dict[str, dict[str, Any]] | None = None,
    shop_urls: dict[str, str] | None = None,
    force: bool = True,
) -> None:
    changed = False
    missing_details = 0
    named_sites = load_named_sites(NAMED_SITES)
    if shop_urls is None:
        shop_urls = cached_shop_urls(jobs) if shops is not None else {}
    for job in jobs:
        for key in ("quickApplyWithoutCV", "detailUrl", "applicationUrl"):
            if key in job:
                del job[key]
                changed = True
        previous = job["unit"]
        unit = resolve_unit(previous, addresses, corrections, geocodes)
        if site_name := named_sites.get(str(unit["id"])):
            unit["type"] = site_name
        related_shop = None
        if shops is None:
            related_shop = previous.get("relatedShop")
        else:
            mapped = map_unit(unit, shops)
            if (bnr := mapped["bnr"]) is not None:
                related_shop = {
                    "bnr": bnr,
                    "shopType": mapped["shopTypeName"],
                    "pageUrl": shop_urls.get(bnr),
                }
        unit["relatedShop"] = related_shop
        changed |= unit != previous
        job["unit"] = unit
        missing_details += not has_unit_details(as_object(addresses.get(str(unit["id"]))))
    if changed or force:
        save_json(
            OUTPUT,
            {"lastUpdated": datetime.now(UTC).isoformat(timespec="seconds"), "jobs": jobs},
        )
    unmapped = sum(job["unit"]["coordinates"] is None for job in jobs)
    label = "Updated" if changed or force else "Unchanged:"
    print(
        f"{label} {OUTPUT.relative_to(ROOT)}: {len(jobs)} jobs "
        f"({unmapped} without coordinates, {missing_details} without complete unit details)."
    )


def maintain(
    jobs: list[dict[str, Any]],
    addresses: dict[str, Any],
    corrections: dict[str, Any],
    geocodes: dict[str, Any],
    limit: int,
    *,
    spar: PoliteOpener,
    nominatim: PoliteOpener,
    migrate: bool = False,
) -> None:
    representatives: dict[str, dict[str, Any]] = {}
    for job in jobs:
        unit_id = job["unit"].get("id")
        if unit_id is not None:
            representatives.setdefault(str(unit_id), job)

    shops = fetch_shops(spar) if limit > 0 else None
    entries = {key: as_object(addresses.get(key)) for key in representatives}
    pending_details = {key for key, entry in entries.items() if not has_unit_details(entry)}
    detail_count = lookup_count = 0
    unresolved = missing_org_types = 0
    for key, job in representatives.items():
        unit = job["unit"]
        entry = entries[key]
        if limit > 0 and key in pending_details:
            detail_count += 1
            LOGGER.info(
                "Unit details %d/%d: unit %s, job %s",
                detail_count,
                len(pending_details),
                key,
                job["id"],
            )
            try:
                details = fetch_site_details(spar, job["id"])
            except HTTPStatusError as error:
                if error.response.status_code not in (404, 410):
                    raise OSError(
                        f"Site details for unit {key}, job {job['id']}: {error}"
                    ) from error
                details = None  # The job may have expired since the snapshot.
            if details:
                updated = entry.copy()
                if details.address is not None and not clean_text(updated.get("address")):
                    updated["address"] = details.address
                for field, value in (
                    ("name", unit.get("name")),
                    ("orgType", details.org_type),
                ):
                    if value and not clean_text(updated.get(field)):
                        updated[field] = value
                if updated != entry:
                    addresses[key] = entry = updated
                    save_json(ADDRESSES, addresses)
        missing_org_types += not clean_text(entry.get("orgType"))
        if resolve_unit(unit, addresses, corrections, geocodes)["coordinates"] is not None:
            continue
        correction = corrections.get(key)
        query = unit_query(entry, correction)
        status = "missing site address"
        if not query and limit == 0:
            status = "site address lookup deferred"
        if query:
            query_key = geocode_key(query)
            if query_key not in geocodes and lookup_count < limit:
                lookup_count += 1
                geocodes[query_key] = geocode(nominatim, query)
                save_json(GEOCODES, geocodes)
            cached = as_object(geocodes.get(query_key))
            if cached.get("status") == "matched" and coordinates(cached) is not None:
                continue
            status = cached.get("status", "Nominatim lookup deferred")
        unresolved += 1
        print(
            f"  {key} ({unit.get('name') or 'unnamed'}): {status}"
            + (f" — {query}" if query else "")
        )

    print(
        f"Site detail requests: {detail_count}; units without orgType: {missing_org_types}; "
        f"Nominatim lookups: {lookup_count}; unresolved units: {unresolved}."
    )
    if unresolved:
        print(
            f"Add verified corrections in {CORRECTIONS.relative_to(ROOT)}, "
            "or run maintain to process deferred lookups."
        )
    write_jobs(jobs, addresses, corrections, geocodes, shops=shops, force=migrate)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    update = commands.add_parser(
        "update", help="Fetch SPAR jobs and shop URLs, and rebuild the frontend dataset."
    )
    maintenance = commands.add_parser(
        "maintain", help="Look up missing unit details and locations for the current dataset."
    )
    rebuild = commands.add_parser(
        "rebuild", help="Apply local corrections and cached data without network requests."
    )
    rebuild.set_defaults(max_requests=0)
    for command in (update, maintenance, rebuild):
        command.add_argument(
            "--verbose", "-v", action="store_true", help="Log all HTTP requests to stderr."
        )
    maintenance.add_argument(
        "--max-requests",
        type=int,
        default=10,
        help="Maximum number of new Nominatim queries (default: 10; 0 skips all network requests).",
    )
    args = parser.parse_args(argv)
    if args.command == "maintain" and args.max_requests < 0:
        parser.error("--max-requests must be non-negative.")
    logging.basicConfig(
        level=logging.INFO if args.verbose else logging.WARNING, format="%(levelname)s: %(message)s"
    )
    # HTTPX2 logs full URLs at INFO; use our redacted request logs instead.
    logging.getLogger("httpx2").setLevel(logging.WARNING)

    try:
        addresses = read_object(ADDRESSES)
        corrections = load_corrections(CORRECTIONS)
        geocodes = read_object(GEOCODES)
        if args.command == "update":
            with PoliteOpener(delay=0.4, timeout=30, retries=3) as spar:
                shops = fetch_shops(spar)
                save_json(SHOPS_CACHE, {"shop": list(shops.values())})
                print(f"Updated {SHOPS_CACHE.relative_to(ROOT)}: {len(shops)} shops.")
                try:
                    jobs = fetch_jobs(spar)
                except RepeatedJobError as error:
                    LOGGER.warning("%s Restarting the jobs fetch once.", error)
                    jobs = fetch_jobs(spar)
                urls = update_shop_urls(spar) if shops else {}
            write_jobs(jobs, addresses, corrections, geocodes, shops=shops, shop_urls=urls)
        else:
            jobs, legacy = read_jobs_snapshot()
            # The public service limits regularly run scripts to four requests per minute.
            with (
                PoliteOpener(delay=0.6, timeout=25, retries=2) as spar,
                PoliteOpener(delay=15.1, timeout=25, retries=0) as nominatim,
            ):
                maintain(
                    jobs,
                    addresses,
                    corrections,
                    geocodes,
                    args.max_requests,
                    spar=spar,
                    nominatim=nominatim,
                    migrate=legacy,
                )
    except (OSError, HTTPStatusError, RuntimeError, ValueError, KeyError, TypeError) as error:
        print(f"{args.command}: {error}", file=sys.stderr)
        return 1
    return 0
