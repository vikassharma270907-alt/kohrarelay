"""AWS AppSync Events HTTP publisher (max 5 JSON-stringified events per call)."""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

APPSYNC_HTTP_DOMAIN = os.getenv("APPSYNC_HTTP_DOMAIN", "")
APPSYNC_API_KEY = os.getenv("APPSYNC_API_KEY", "")
DEFAULT_PUBLISH_TIMEOUT_SEC = 2.5

_SAFE_CHANNEL_RE = re.compile(r"[^A-Za-z0-9_-]+")


def sanitize_channel_id(trip_id: str) -> str:
    """Produce a URL-safe AppSync Events channel segment for a trip ID."""
    cleaned = _SAFE_CHANNEL_RE.sub("_", str(trip_id or "").strip()).strip("_")
    return urllib.parse.quote(cleaned[:64] or "unknown", safe="")


def publish_trip_event(
    trip_id: str,
    event_payload: dict[str, Any],
    timeout: float = DEFAULT_PUBLISH_TIMEOUT_SEC,
) -> dict[str, Any]:
    """Publish one JSON-stringified event to `/trips/<trip_id>` via AppSync Events HTTP."""
    if not APPSYNC_HTTP_DOMAIN or not APPSYNC_API_KEY:
        return {"published": False, "reason": "appsync_not_configured"}

    safe_id = sanitize_channel_id(trip_id)
    url = f"https://{APPSYNC_HTTP_DOMAIN}/event"
    body = json.dumps(
        {
            "channel": f"/trips/{safe_id}",
            "events": [json.dumps(event_payload, default=str)],
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "content-type": "application/json",
            "x-api-key": APPSYNC_API_KEY,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return {"published": 200 <= resp.status < 300, "status": resp.status, "response": raw[:200]}
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        return {"published": False, "reason": str(exc)[:180]}
