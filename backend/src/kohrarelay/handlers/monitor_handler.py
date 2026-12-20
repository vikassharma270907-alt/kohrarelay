"""EventBridge Scheduler periodic active-trip poller using GSI1 (zero DynamoDB scans)."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any

from kohrarelay.fixtures import load_corridors
from kohrarelay.store import DynamoStore
from kohrarelay.weather_client import fetch_corridor_weather

AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
_IST = timezone(timedelta(hours=5, minutes=30))
_CW_CLIENTS: dict[str, Any] = {}


def _get_cw_client(region: str = AWS_REGION) -> Any:
    if region not in _CW_CLIENTS:
        import boto3  # type: ignore[import-untyped]

        _CW_CLIENTS[region] = boto3.client("cloudwatch", region_name=region)
    return _CW_CLIENTS[region]


def _emit_visibility_metric(hub_code: str, visibility_m: float) -> None:
    try:
        cw = _get_cw_client(AWS_REGION)
        cw.put_metric_data(
            Namespace="KohraRelay",
            MetricData=[
                {
                    "MetricName": "CorridorVisibilityM",
                    "Value": float(visibility_m),
                    "Unit": "Meters",
                    "Dimensions": [{"Name": "HubCode", "Value": hub_code}],
                }
            ],
        )
    except Exception:
        pass


def _now_ist_str() -> str:
    return datetime.now(_IST).strftime("%Y-%m-%dT%H:%M")


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:  # noqa: ARG001
    store = DynamoStore()
    corridors = load_corridors()
    active_trips = store.list_active_trips(limit=25)
    checked = 0
    live_weather_ok = 0
    deactivated_cleaned = 0

    for trip in active_trips:
        trip_id = str(trip.get("trip_id") or "")
        if not trip_id:
            continue
        if trip.get("trip_active") is False:
            store.update_trip_state(trip_id, trip_active=False)
            deactivated_cleaned += 1
            continue

        hub_code = str(trip.get("hub_code", "NDLS")).upper()
        station = corridors["stations"].get(hub_code, corridors["stations"]["NDLS"])
        validated_hub = str(station.get("code") or "NDLS").upper()
        weather = fetch_corridor_weather(station["lat"], station["lon"], timeout=4.0)
        checked_at_ist = _now_ist_str()

        if weather.get("ok"):
            vis_m = float(weather["visibility_m"])
            store.update_trip_state(
                trip_id,
                trip_active=True,  # Advances GSI1SK by +15m so trips >25 rotate fairly
                extra_updates={
                    "last_weather_check_ist": weather.get("observed_hour_ist") or checked_at_ist,
                    "last_visibility_m": vis_m,
                    "last_weather_source": weather.get("source_badge", "LIVE_WEATHER"),
                },
            )
            _emit_visibility_metric(validated_hub, vis_m)
            live_weather_ok += 1
        else:
            store.update_trip_state(
                trip_id,
                trip_active=True,
                extra_updates={
                    "last_weather_check_ist": checked_at_ist,
                    "last_weather_source": "WEATHER_FALLBACK",
                },
            )
        checked += 1

    return {
        "ok": True,
        "checked_active_trips": checked,
        "live_weather_ok": live_weather_ok,
        "deactivated_cleaned": deactivated_cleaned,
    }
