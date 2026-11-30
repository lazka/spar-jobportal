"""Match jobs organization units to the public SPAR app shop catalogue."""

from __future__ import annotations

import json
import math
import re
from typing import Any

from .http_client import PoliteOpener
from .storage import as_object, clean_text

SHOPS_ENDPOINT = "https://api-scp.spar-ics.com/mobile/b2c/apps/spar/v1/spar-app-at/v8/public/shops"
STORE_FINDER_ORIGIN = "https://www.spar.at"
STORE_FINDER_ENDPOINT = f"{STORE_FINDER_ORIGIN}/standorte/_jcr_content.stores.v2.html"
REGIONAL_STORE = re.compile(
    r"(?:(?:SM[123]?-|ES[123]?-|GM-|CITY-|EH|SYS)0|ZN\s+0?)([1-6])-([0-9]{3,4})(?![0-9])"
)
INTERSPAR_UNIT = re.compile(r"IM([0-9]{2})(-100)?")


def fetch_shops(opener: PoliteOpener) -> dict[str, dict[str, Any]]:
    """Fetch and index the mobile catalogue by branch number."""
    _, body = opener.get(SHOPS_ENDPOINT, "application/json")
    return index_shops(as_object(json.loads(body)))


def index_shops(catalogue: dict[str, Any]) -> dict[str, dict[str, Any]]:
    shops = catalogue.get("shop")
    if not isinstance(shops, list) or not shops:
        raise ValueError("Expected a non-empty mobile shop catalogue.")
    by_bnr: dict[str, dict[str, Any]] = {}
    for raw in shops:
        shop = as_object(raw)
        bnr = clean_text(shop.get("bnr"))
        if not bnr or bnr in by_bnr or not clean_text(shop.get("shopTypeName")):
            raise ValueError("The mobile shop catalogue has an invalid or duplicate shop entry.")
        by_bnr[bnr] = shop
    return by_bnr


def shop_site_name(unit: dict[str, Any], shop: dict[str, Any]) -> str | None:
    name = clean_text(shop.get("name"))
    location = as_object(shop.get("location"))
    street = clean_text(location.get("address"))
    post = clean_text(location.get("post"))
    if not (name and street and post):
        return None

    # A related shop can be at a different address from the hiring unit's site.
    address = clean_text(unit.get("address")) or ""
    unit_street, _, locality = address.rpartition(",")
    same_address = (
        re.sub(r"\W+", "", unit_street.casefold()) == re.sub(r"\W+", "", street.casefold())
        and locality.strip().split(" ", 1)[0] == post
    )
    point = unit.get("coordinates")
    geo = as_object(location.get("geo"))
    lat, lon = geo.get("lat"), geo.get("lon")
    if not same_address:
        if point is None or not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
            return None
        # Approximate metres per degree at Austrian latitudes.
        if math.hypot((point[0] - lat) * 111_000, (point[1] - lon) * 75_000) > 250:
            return None
    return name


def fetch_shop_urls(opener: PoliteOpener) -> dict[str, str]:
    """Read the full store-finder listing, without geographic filters."""
    _, body = opener.get(STORE_FINDER_ENDPOINT, "application/json")
    stores = json.loads(body)
    if not isinstance(stores, list) or not stores:
        raise ValueError("Expected a non-empty list from the SPAR store finder.")
    urls = {}
    for raw in stores:
        entry = as_object(raw)
        bnr = clean_text(entry.get("locationId"))
        if bnr is None:
            raise ValueError("The SPAR store finder returned an entry without a locationId.")
        page = clean_text(entry.get("pageUrl"))
        if page and re.fullmatch(r"/standorte/[\w%.-]+", page) and not page.endswith(("/.", "/..")):
            urls[bnr] = f"{STORE_FINDER_ORIGIN}{page}"
    if not urls:
        raise ValueError("The SPAR store finder returned no store-page URLs.")
    return urls


def unit_code(name: str) -> str:
    """Separate the leading code from the human-readable unit name."""
    name = name.lstrip()
    # The regional store code ends at the first non-digit after the branch number.
    if match := REGIONAL_STORE.match(name):
        return match[0]
    return name.split(maxsplit=1)[0] if name else ""


def decode_bnr(code: str) -> str | None:
    """Derive a candidate catalogue bnr from a store unit code."""
    if match := REGIONAL_STORE.fullmatch(code):
        prefix, branch = match.groups()
        number = int(branch)
        return str(int(prefix) * 1000 + number if number < 1000 else number)
    if match := INTERSPAR_UNIT.fullmatch(code):
        suffix = "1" if match[2] else "0"
        return f"8{match[1]}{suffix}"
    return None


def map_unit(
    unit: dict[str, Any],
    by_bnr: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    name = clean_text(unit.get("name"))
    candidate = decode_bnr(unit_code(name or ""))
    shop = by_bnr.get(candidate, {}) if candidate else {}
    return {
        "name": name,
        "bnr": shop.get("bnr"),
        "shopType": shop.get("type"),
        "shopTypeName": shop.get("shopTypeName"),
    }
