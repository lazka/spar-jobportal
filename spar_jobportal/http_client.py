"""Throttled HTTP requests for the data updater."""

from __future__ import annotations

import logging
import random
import time
import urllib.parse
from types import TracebackType
from typing import Self

import httpx2

LOGGER = logging.getLogger(__name__)
USER_AGENT = "SPARJobsStatsBot/1.0 (+public-careers-statistics)"


def log_target(url: str) -> str:
    """Keep the host and path, but never log credentials or query parameters."""
    parts = urllib.parse.urlsplit(url)
    return f"{parts.scheme}://{parts.netloc.rsplit('@', 1)[-1]}{parts.path}"


class PoliteOpener:
    def __init__(self, delay: float, timeout: float, retries: int) -> None:
        self.client = httpx2.Client(
            http2=True,
            follow_redirects=True,
            timeout=timeout,
            headers={
                "User-Agent": USER_AGENT,
                "Accept-Language": "de-AT,de;q=0.9,en;q=0.7",
                "Accept-Encoding": "gzip",
            },
        )
        self.delay = delay
        self.retries = retries
        self.last_request_at = 0.0

    def __enter__(self) -> Self:
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc_value: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        self.client.close()

    def get(
        self, url: str, accept: str, extra_headers: dict[str, str] | None = None
    ) -> tuple[httpx2.Response, bytes]:
        headers = {"Accept": accept, **(extra_headers or {})}

        target = log_target(url)
        attempts = self.retries + 1
        for attempt in range(attempts):
            pause = self.delay - (time.monotonic() - self.last_request_at)
            if pause > 0:
                time.sleep(pause)
            self.last_request_at = time.monotonic()
            LOGGER.info("GET %s (attempt %d/%d)", target, attempt + 1, attempts)

            try:
                response = self.client.get(url, headers=headers)
            except httpx2.RequestError as error:
                label = type(error).__name__
                LOGGER.warning("GET %s -> %s (attempt %d/%d)", target, label, attempt + 1, attempts)
                if not isinstance(error, httpx2.TransportError) or attempt == self.retries:
                    raise OSError(f"GET {target} failed: {label}") from error
                wait = 2**attempt
            else:
                status = response.status_code
                if response.is_success:
                    LOGGER.info(
                        "GET %s -> HTTP %d via %s (%.2fs)",
                        target,
                        status,
                        response.http_version,
                        time.monotonic() - self.last_request_at,
                    )
                    return response, response.content

                LOGGER.warning(
                    "GET %s -> HTTP %d (attempt %d/%d)", target, status, attempt + 1, attempts
                )
                retryable = status == 429 or 500 <= status <= 599
                if not retryable or attempt == self.retries:
                    raise httpx2.HTTPStatusError(
                        f"GET {target} returned HTTP {status}",
                        request=response.request,
                        response=response,
                    )
                retry_after = response.headers.get("Retry-After")
                try:
                    wait = float(retry_after) if retry_after else 2**attempt
                except ValueError:
                    wait = 2**attempt

            delay = min(wait + random.uniform(0, 0.4), 30)
            LOGGER.info("Retrying GET %s in %.1fs", target, delay)
            time.sleep(delay)

        raise AssertionError("No HTTP request attempt was made.")
