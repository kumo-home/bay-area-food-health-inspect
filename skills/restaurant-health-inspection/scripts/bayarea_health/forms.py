"""Cookie-preserving transport for county WebForms portals."""

from __future__ import annotations

import http.cookiejar
import socket
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, Request, build_opener

from .common import MAX_RESPONSE_BYTES, USER_AGENT, SourceError


class Session:
    """GET/POST that keep the ASP.NET session cookie. Returns the page as text."""

    def __init__(self, timeout: float, headers: dict | None = None) -> None:
        self.timeout = timeout
        self.headers = headers or {}
        self.opener = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def open(self, url: str, form: dict | None = None) -> str:
        """Retry a timeout once with the same session cookies."""
        data = urlencode(form).encode() if form is not None else None
        headers = {"User-Agent": USER_AGENT, **self.headers}
        if data is not None:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        for attempt in (1, 2):
            try:
                with self.opener.open(Request(url, data=data, headers=headers), timeout=self.timeout) as resp:
                    body = resp.read(MAX_RESPONSE_BYTES + 1)
                break
            except HTTPError as exc:
                raise SourceError(f"County website request failed (HTTP {exc.code}).") from exc
            except (URLError, TimeoutError, OSError) as exc:
                reason = getattr(exc, "reason", exc)
                if attempt == 1 and isinstance(reason, (TimeoutError, socket.timeout)):
                    continue
                raise SourceError(
                    f"County website could not be reached: {reason}. It is sometimes slow; "
                    "try again in a minute, or open portal_url in a browser."
                ) from exc
        if len(body) > MAX_RESPONSE_BYTES:
            raise SourceError("County website page exceeded the size limit.")
        return body.decode("utf-8", errors="replace")
