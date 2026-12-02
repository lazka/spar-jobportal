import logging
from unittest.mock import patch

import httpx2
import pytest

from spar_jobportal.http_client import PoliteOpener


def test_forbidden_request_logs_path_and_status_without_query(caplog):
    url = "https://jobs.spar.at/de_DE/SparCareers/job-detail/7905?token=private"
    forbidden = httpx2.Response(403, request=httpx2.Request("GET", url))
    with (
        PoliteOpener(delay=0, timeout=1, retries=2) as opener,
        patch.object(opener.client, "get", return_value=forbidden) as get,
        pytest.raises(httpx2.HTTPStatusError, match=r"job-detail/7905 returned HTTP 403$"),
    ):
        opener.get(url, "text/html")
    get.assert_called_once()
    assert "GET https://jobs.spar.at/de_DE/SparCareers/job-detail/7905 -> HTTP 403" in caplog.text
    assert "token" not in caplog.text
    assert "private" not in caplog.text


def test_verbose_http_logging_reports_retry_and_success(caplog):
    url = "https://jobs.spar.at/45/_portalList?qtvc=private"
    response = httpx2.Response(200, content=b"private response body")
    retry = httpx2.Response(429, headers={"Retry-After": "2"})

    with (
        PoliteOpener(delay=0, timeout=1, retries=1) as opener,
        caplog.at_level(logging.INFO),
        patch.object(opener.client, "get", side_effect=[retry, response]),
        patch("spar_jobportal.http_client.random.uniform", return_value=0),
        patch("spar_jobportal.http_client.time.sleep") as sleep,
    ):
        assert opener.get(url, "application/json") == (response, b"private response body")

    sleep.assert_called_once_with(2)
    assert "HTTP 429 (attempt 1/2)" in caplog.text
    assert "Retrying GET https://jobs.spar.at/45/_portalList in 2.0s" in caplog.text
    assert "GET https://jobs.spar.at/45/_portalList (attempt 2/2)" in caplog.text
    assert "HTTP 200" in caplog.text
    assert "private" not in caplog.text
