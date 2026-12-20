"""AWS AppSync Events HTTP publisher (max 5 JSON-stringified events per call)."""

from __future__ import annotations

import http.client
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
APPSYNC_HTTP_DOMAIN = os.getenv("APPSYNC_HTTP_DOMAIN", "")
APPSYNC_API_KEY = os.getenv("APPSYNC_API_KEY", "")
APPSYNC_AUTH_MODE = os.getenv("APPSYNC_AUTH_MODE", "").strip().upper()
DEFAULT_PUBLISH_TIMEOUT_SEC = 2.5

_SAFE_CHANNEL_RE = re.compile(r"[^A-Za-z0-9_-]+")


def sanitize_channel_id(trip_id: str) -> str:
    """Produce a URL-safe AppSync Events channel segment for a trip ID."""
    cleaned = _SAFE_CHANNEL_RE.sub("_", str(trip_id or "").strip()).strip("_")
    return urllib.parse.quote(cleaned[:64] or "unknown", safe="")


def _sign_appsync_iam_headers(url: str, body: bytes, region: str) -> dict[str, str]:
    """Build SigV4 Authorization headers for AWS AppSync Events IAM publish."""
    import boto3  # type: ignore[import-untyped]
    from botocore.auth import SigV4Auth  # type: ignore[import-untyped]
    from botocore.awsrequest import AWSRequest  # type: ignore[import-untyped]

    session = boto3.Session()
    credentials = session.get_credentials()
    if credentials is None:
        raise RuntimeError("AWS credentials unavailable for AppSync IAM signing")
    frozen = credentials.get_frozen_credentials()
    aws_req = AWSRequest(
        method="POST",
        url=url,
        data=body,
        headers={"content-type": "application/json"},
    )
    SigV4Auth(frozen, "appsync", region).add_auth(aws_req)
    return {k: str(v) for k, v in aws_req.headers.items()}


def publish_trip_event(
    trip_id: str,
    event_payload: dict[str, Any],
    timeout: float = DEFAULT_PUBLISH_TIMEOUT_SEC,
) -> dict[str, Any]:
    """Publish one JSON-stringified event to `/trips/<trip_id>` via AppSync Events HTTP."""
    if not APPSYNC_HTTP_DOMAIN:
        return {"published": False, "reason": "appsync_not_configured"}

    use_iam = APPSYNC_AUTH_MODE == "IAM" or not APPSYNC_API_KEY
    safe_id = sanitize_channel_id(trip_id)
    url = f"https://{APPSYNC_HTTP_DOMAIN}/event"
    body = json.dumps(
        {
            "channel": f"/trips/{safe_id}",
            "events": [json.dumps(event_payload, default=str)],
        }
    ).encode("utf-8")

    if use_iam:
        try:
            headers = _sign_appsync_iam_headers(url, body, AWS_REGION)
        except Exception as exc:
            return {"published": False, "reason": f"iam_sign_failed:{str(exc)[:140]}"}
    else:
        headers = {
            "content-type": "application/json",
            "x-api-key": APPSYNC_API_KEY,
        }

    req = urllib.request.Request(
        url,
        data=body,
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            ok = 200 <= resp.status < 300
            if ok and raw:
                try:
                    parsed = json.loads(raw)
                    if isinstance(parsed, dict) and parsed.get("failed"):
                        return {
                            "published": False,
                            "status": resp.status,
                            "reason": "appsync_partial_failure",
                            "response": raw[:200],
                        }
                except ValueError:
                    pass
            return {"published": ok, "status": resp.status, "response": raw[:200]}
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError, UnicodeDecodeError) as exc:
        return {"published": False, "reason": str(exc)[:180]}
