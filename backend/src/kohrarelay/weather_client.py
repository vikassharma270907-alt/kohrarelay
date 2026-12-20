"""Keyless Open-Meteo hourly forecast adapter pinned to Asia/Kolkata timezone.

Audit fixes:
- Open-Meteo publishes `visibility` under `hourly` variables (already in metres),
  NOT `current`. Timestamps default to GMT unless `timezone=Asia/Kolkata` is set.
- Catches (URLError, TimeoutError, ValueError, KeyError, OSError, TypeError, IndexError).
- Rejects None/bool/non-finite elements and short hourly arrays cleanly.
- Uses nearest-timestamp lookup when exact `lookup_hour` is absent from `times`.
"""

from __future__ import annotations

import http.client
import json
import math
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

IST = timezone(timedelta(hours=5, minutes=30))
_MAX_RESPONSE_BYTES = 262_144
_CACHE_TTL_SEC = 600.0
_WEATHER_CACHE: dict[tuple[float, float, str], tuple[float, dict]] = {}
OPEN_METEO_URL = (
    "https://api.open-meteo.com/v1/forecast"
    "?latitude={lat}&longitude={lon}"
    "&hourly=visibility,temperature_2m,dew_point_2m,wind_speed_10m,weather_code"
    "&timezone=Asia/Kolkata&forecast_days=1"
)


def _current_ist_hour_iso() -> str:
    now_ist = datetime.now(IST)
    return now_ist.strftime("%Y-%m-%dT%H:00")


def _extract_numeric(series: Any, idx: int, cast_fn: Callable[[Any], Any], name: str) -> Any:
    if not isinstance(series, list) or idx >= len(series):
        raise IndexError(f"hourly.{name} missing index {idx}")
    raw = series[idx]
    if raw is None or isinstance(raw, bool):
        raise TypeError(f"hourly.{name}[{idx}] is invalid ({raw!r})")
    num = float(raw)
    if not math.isfinite(num):
        raise ValueError(f"hourly.{name}[{idx}] is non-finite ({raw!r})")
    return cast_fn(num)


def _to_naive_ist(dt: datetime) -> datetime:
    if dt.tzinfo is not None:
        return dt.astimezone(IST).replace(tzinfo=None)
    return dt


def _find_nearest_hour_index(times: list[str], target_hour_iso: str) -> tuple[int, bool]:
    """Return (index, exact_match) picking the closest parseable ISO timestamp on miss."""
    try:
        return times.index(target_hour_iso), True
    except ValueError:
        pass

    target_dt = _to_naive_ist(datetime.fromisoformat(target_hour_iso))
    best_idx: int | None = None
    best_diff: float | None = None
    for idx, ts in enumerate(times):
        try:
            cand_dt = _to_naive_ist(datetime.fromisoformat(str(ts)))
        except ValueError:
            continue
        diff = abs((cand_dt - target_dt).total_seconds())
        if best_diff is None or diff < best_diff:
            best_diff = diff
            best_idx = idx

    if best_idx is None:
        raise ValueError(f"no parseable timestamps near {target_hour_iso!r}")
    return best_idx, False


def clear_weather_cache() -> None:
    """Clear in-memory Open-Meteo TTL cache (useful in tests)."""
    _WEATHER_CACHE.clear()


def fetch_corridor_weather(
    lat: float,
    lon: float,
    timeout: float = 4.0,
    target_hour_iso: str | None = None,
) -> dict:
    """Fetch hourly IST fog observations from Open-Meteo with TTL cache and graceful fallback."""
    lookup_hour = target_hour_iso or _current_ist_hour_iso()
    cache_key = (round(float(lat), 3), round(float(lon), 3), lookup_hour)
    now_mono = time.monotonic()
    cached = _WEATHER_CACHE.get(cache_key)
    if cached is not None and (now_mono - cached[0]) < _CACHE_TTL_SEC:
        return dict(cached[1])

    url = OPEN_METEO_URL.format(lat=lat, lon=lon)
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "KohraRelay/1.0 (WinterHacks2026)"},
            method="GET",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read(_MAX_RESPONSE_BYTES).decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("Open-Meteo payload must be a JSON object")

        hourly = payload.get("hourly")
        if not isinstance(hourly, dict):
            raise ValueError("missing hourly object in Open-Meteo response")
        times = hourly.get("time") or []
        if not isinstance(times, list) or not times:
            raise ValueError("missing hourly.time in Open-Meteo response")

        idx, exact_match = _find_nearest_hour_index(times, lookup_hour)

        visibility_m = _extract_numeric(hourly.get("visibility"), idx, float, "visibility")
        temp_c = _extract_numeric(hourly.get("temperature_2m"), idx, float, "temperature_2m")
        dew_point_c = _extract_numeric(hourly.get("dew_point_2m"), idx, float, "dew_point_2m")
        wind_kmh = _extract_numeric(hourly.get("wind_speed_10m"), idx, float, "wind_speed_10m")
        weather_code = _extract_numeric(hourly.get("weather_code"), idx, int, "weather_code")

        out = {
            "ok": True,
            "source_badge": "LIVE_WEATHER",
            "provider": "open-meteo",
            "observed_hour_ist": times[idx],
            "matched_exact_hour": exact_match,
            "visibility_m": visibility_m,
            "temp_c": temp_c,
            "dew_point_c": dew_point_c,
            "wind_kmh": wind_kmh,
            "weather_code": weather_code,
        }
        if len(_WEATHER_CACHE) > 64:
            _WEATHER_CACHE.clear()
        _WEATHER_CACHE[cache_key] = (now_mono, dict(out))
        return out
    except (
        urllib.error.URLError,
        http.client.HTTPException,
        TimeoutError,
        ValueError,
        KeyError,
        OSError,
        TypeError,
        IndexError,
        AttributeError,
        UnicodeDecodeError,
    ) as exc:
        return {
            "ok": False,
            "source_badge": "WEATHER_FALLBACK",
            "provider": "open-meteo-fallback",
            "error": str(exc)[:160],
            "visibility_m": None,
            "temp_c": None,
            "dew_point_c": None,
            "wind_kmh": None,
            "weather_code": None,
        }
