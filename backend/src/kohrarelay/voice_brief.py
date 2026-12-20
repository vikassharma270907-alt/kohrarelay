"""Amazon Polly Neural Kajal (en-IN & hi-IN) voice brief generator + private S3 vault."""

from __future__ import annotations

import contextlib
import os
import re
from typing import Any, Callable

from kohrarelay.policy_guard import CedarPolicyDeniedError, check_cedar_allowed

AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
AUDIO_BUCKET = os.getenv("AUDIO_BUCKET", "")

_SAFE_KEY_RE = re.compile(r"[^A-Za-z0-9_-]+")
_SENTENCE_END_RE = re.compile(r"[.।॥!?](?:\s|$)")

_POLLY_CLIENTS: dict[str, Any] = {}
_S3_CLIENTS: dict[str, Any] = {}


def sanitize_key_segment(value: str, fallback: str = "unknown") -> str:
    """Sanitize an identifier for safe S3 object keys (no slashes, traversal, or control chars)."""
    cleaned = _SAFE_KEY_RE.sub("_", str(value or "").strip()).strip("_")
    return cleaned[:64] or fallback


def truncate_on_sentence_boundary(text: str, max_chars: int = 900, lang_code: str = "en-IN") -> str:
    """Truncate text cleanly at a sentence boundary (supports English and Devanagari danda)."""
    normalized = str(text or "").strip()
    if len(normalized) <= max_chars:
        return normalized
    window = normalized[:max_chars]
    last_end = -1
    for match in _SENTENCE_END_RE.finditer(window):
        last_end = match.end()
    if last_end >= max_chars // 3:
        return window[:last_end].strip()
    space_idx = window.rfind(" ")
    if space_idx >= max_chars // 2:
        terminator = "।" if lang_code.startswith("hi") else "."
        return window[:space_idx].rstrip(" ,;:-।॥") + terminator
    return window.rstrip()


def _get_polly_client(region: str = AWS_REGION) -> Any:
    if region not in _POLLY_CLIENTS:
        import boto3  # type: ignore[import-untyped]

        _POLLY_CLIENTS[region] = boto3.client("polly", region_name=region)
    return _POLLY_CLIENTS[region]


def _get_s3_client(region: str = AWS_REGION) -> Any:
    if region not in _S3_CLIENTS:
        import boto3  # type: ignore[import-untyped]

        kwargs: dict[str, Any] = {
            "region_name": region,
            "endpoint_url": f"https://s3.{region}.amazonaws.com",
        }
        try:
            from botocore.config import Config  # type: ignore[import-untyped]

            kwargs["config"] = Config(
                signature_version="s3v4", s3={"addressing_style": "virtual"}
            )
        except Exception:
            pass
        try:
            _S3_CLIENTS[region] = boto3.client("s3", **kwargs)
        except TypeError:
            _S3_CLIENTS[region] = boto3.client("s3", region_name=region)
    return _S3_CLIENTS[region]


def synthesize_and_upload_voice_briefs(
    trip: dict[str, Any],
    rescue_id: str,
    english_brief: str,
    hindi_brief: str,
    risk_state: str = "RED",
    audit_writer: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Gate via Cedar, synthesize en-IN and hi-IN Kajal MP3s, upload to private S3."""
    trip_id = str(trip.get("trip_id") or trip.get("tripId") or "unknown")
    safe_trip = sanitize_key_segment(trip_id, "trip")
    safe_rescue = sanitize_key_segment(rescue_id, "rescue")
    key_en = f"audio/{safe_trip}/{safe_rescue}_en.mp3"
    key_hi = f"audio/{safe_trip}/{safe_rescue}_hi.mp3"

    trip_for_cedar = {**trip, "trip_id": safe_trip}
    decision = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"generate_voice_brief"',
        trip_for_cedar,
        {"risk_state": risk_state},
    )
    if audit_writer:
        audit_writer(
            {
                "principal": 'Agent::"kohrarelay-planner"',
                "action": 'Action::"generate_voice_brief"',
                "decision": decision["decision"],
                "policy_ids": decision["policy_ids"],
                "reason": decision.get("reason", ""),
                "context_snapshot": {"risk_state": risk_state},
            }
        )
    if not decision["allowed"]:
        raise CedarPolicyDeniedError(decision)

    if not AUDIO_BUCKET:
        return {
            "audio_s3_key_en": None,
            "audio_s3_key_hi": None,
            "voice_status": "local_no_s3_bucket",
            "polly_chars": 0,
            "polly_est_cost_usd": 0.0,
        }

    uploaded: dict[str, str | None] = {"en-IN": None, "hi-IN": None}
    errors: list[str] = []
    polly_chars = 0

    try:
        polly = _get_polly_client(AWS_REGION)
        s3 = _get_s3_client(AWS_REGION)
    except Exception as exc:
        return {
            "audio_s3_key_en": None,
            "audio_s3_key_hi": None,
            "voice_status": "voice_unavailable",
            "voice_error": str(exc)[:180],
            "polly_chars": 0,
            "polly_est_cost_usd": 0.0,
        }

    for lang_code, raw_text, s3_key in [
        ("en-IN", english_brief, key_en),
        ("hi-IN", hindi_brief, key_hi),
    ]:
        text = truncate_on_sentence_boundary(raw_text, 900, lang_code=lang_code)
        if not text:
            errors.append(f"{lang_code}:empty_brief")
            continue
        try:
            resp = polly.synthesize_speech(
                Engine="neural",
                VoiceId="Kajal",
                OutputFormat="mp3",
                LanguageCode=lang_code,
                Text=text,
            )
            with contextlib.closing(resp["AudioStream"]) as stream:
                audio_bytes = stream.read()
            if not audio_bytes:
                errors.append(f"{lang_code}:empty_audio")
                continue
            polly_chars += len(text)
            s3.put_object(
                Bucket=AUDIO_BUCKET,
                Key=s3_key,
                Body=audio_bytes,
                ContentType="audio/mpeg",
                ServerSideEncryption="AES256",
            )
            uploaded[lang_code] = s3_key
        except Exception as exc:
            errors.append(f"{lang_code}:{type(exc).__name__}:{str(exc)[:80]}")

    has_en = uploaded["en-IN"] is not None
    has_hi = uploaded["hi-IN"] is not None
    if has_en and has_hi:
        status = "polly_kajal_s3_ready"
    elif has_en or has_hi:
        status = "polly_kajal_partial"
    else:
        status = "voice_unavailable"

    result: dict[str, Any] = {
        "audio_s3_key_en": uploaded["en-IN"],
        "audio_s3_key_hi": uploaded["hi-IN"],
        "voice_status": status,
        "polly_chars": polly_chars,
        "polly_est_cost_usd": round(polly_chars * 16.0 / 1_000_000.0, 6),
    }
    if errors:
        result["voice_error"] = "; ".join(errors)[:180]
    return result


def mint_presigned_audio_url(s3_key: str | None, expires_in: int = 900) -> str | None:
    """Dynamically mint a 15-minute presigned S3 get_object URL (never stored statically)."""
    if not s3_key or not AUDIO_BUCKET:
        return None
    if not s3_key.startswith("audio/") or ".." in s3_key:
        return None
    try:
        s3 = _get_s3_client(AWS_REGION)
        return s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": AUDIO_BUCKET, "Key": s3_key},
            ExpiresIn=expires_in,
        )
    except Exception:
        return None
