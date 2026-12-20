"""Tests for Open-Meteo adapter, alternate service ranking, grounding verification, and rescue agent."""

import json
import sys
import types
from pathlib import Path
from unittest.mock import patch

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from kohrarelay.rescue_agent import (
    _extract_json_or_raise,
    build_rescue_plan,
    filter_alternates,
    verify_plan_numbers,
)
from kohrarelay.weather_client import clear_weather_cache, fetch_corridor_weather


class _FakeResp:
    def __init__(self, payload: dict):
        self._payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self, n: int = -1):
        data = json.dumps(self._payload).encode("utf-8")
        return data if n < 0 else data[:n]


def test_filter_alternates_ndls_ddn_and_umb_no_cross_destination():
    ddn = filter_alternates("NDLS", "DDN", "elderly", limit=3)
    assert len(ddn) == 3
    assert all(a["destination"] == "DDN" for a in ddn)
    assert all("gate_hint" in a and a["gate_hint"] for a in ddn)

    umb = filter_alternates("NDLS", "UMB", 1.5, limit=3)
    assert len(umb) == 3
    assert all(a["destination"] == "UMB" for a in umb)
    assert all("gate_hint" in a and a["gate_hint"] for a in umb)

    # Non-existent destination must NOT fall back to DDN/UMB trains
    assert filter_alternates("NDLS", "ZZZ", "standard", limit=3) == []


def test_build_rescue_plan_handles_unknown_destination_without_crash():
    trip = {
        "trip_id": "custom-lko",
        "hub_code": "NDLS",
        "destination": "LKO",
        "mobility": "elderly",
        "trip_active": True,
    }
    risk = {
        "p_miss": 0.9374,
        "expected_margin_min": -37.1,
        "margin_std_min": 24.1,
        "reported_delay_min": 58.0,
        "state": "RED",
    }
    fog = {"imd_band": "VERY_DENSE_FOG", "visibility_m": 48, "observed_hour_ist": "2026-12-20T22:50"}
    plan = build_rescue_plan(trip, risk, fog)
    assert plan["ranked_options"] == []
    assert plan["plan_source"] == "deterministic_fallback_bedrock_unavailable"
    assert len(plan["sms_digest"]) <= 160
    assert "No sample alternates" in plan["whatsapp_share_text"]
    assert plan["tdr_advisory"]["linked_pnr"] is True
    assert plan["tdr_advisory"]["eligible_status"] == "LIKELY_ELIGIBLE_LINKED_PNR"


def test_extract_json_handles_prose_braces():
    raw = (
        "Note {internal context} before output:\n"
        '{"recommended_action":"Hold ALT-TRAIN-12401","english_brief":"OK","hindi_brief":"ठीक",'
        '"family_pickup_note":"Wait","ranked_options":[{"id":"ALT-TRAIN-12401"}]}\n'
        "Trailing {note}."
    )
    parsed = _extract_json_or_raise(raw)
    assert parsed["recommended_action"] == "Hold ALT-TRAIN-12401"


def test_verify_plan_numbers_passes_valid_and_rejects_hallucinations():
    alts = filter_alternates("NDLS", "DDN", "elderly", limit=3)
    top = alts[0]
    risk = {"p_miss": 0.9374, "expected_margin_min": -37.1, "state": "RED"}
    fog = {"imd_band": "VERY_DENSE_FOG", "visibility_m": 48}

    good_plan = {
        "recommended_action": f"Hold {top['id']} at {top['depart_hhmm']}",
        "english_brief": f"Miss risk is 94%. Take {top['service_name']} at {top['depart_hhmm']} for ₹{top['fare_inr_est']}.",
        "hindi_brief": f"जोखिम 94% है। {top['depart_hhmm']} की सेवा देखें।",
        "family_pickup_note": f"Backup departs {top['depart_hhmm']}.",
        "ranked_options": alts,
    }
    ok = verify_plan_numbers(good_plan, alts, risk, fog)
    assert ok["numbers_verified"] is True
    assert ok["unverified_tokens"] == []
    assert ok["verified_facts_label"].endswith("facts verified")

    bad_plan = {
        "recommended_action": "Take train 99999 at 21:17 for ₹1999",
        "english_brief": "Only 12% risk now! Use ALT-FAKE-000.",
        "hindi_brief": "ठीक है",
        "family_pickup_note": "Wait",
        "ranked_options": [{"id": "ALT-TRAIN-12401", "fare_inr_est": 123, "depart_hhmm": "04:44"}],
    }
    bad = verify_plan_numbers(bad_plan, alts, risk, fog)
    assert bad["numbers_verified"] is False
    assert any("99999" in t for t in bad["unverified_tokens"])
    assert any("1999" in t for t in bad["unverified_tokens"])
    assert any("21:17" in t for t in bad["unverified_tokens"])
    assert any("12%" in t for t in bad["unverified_tokens"])
    assert any("ALT-FAKE-000" in t for t in bad["unverified_tokens"])


def test_build_rescue_plan_honest_fallback_without_bedrock():
    trip = {
        "trip_id": "test-trip",
        "hub_code": "NDLS",
        "destination": "DDN",
        "mobility": "elderly",
        "trip_active": True,
        "privacy_quiet_mode": True,
        "family_auto_notify": False,
        "linked_pnr": True,
    }
    risk = {"p_miss": 0.9374, "expected_margin_min": -37.1, "margin_std_min": 24.1, "reported_delay_min": 58, "state": "RED"}
    fog = {"imd_band": "VERY_DENSE_FOG", "visibility_m": 48, "observed_hour_ist": "2026-12-20T22:50"}
    audits = []
    plan = build_rescue_plan(trip, risk, fog, audit_writer=audits.append)
    assert plan["plan_source"] == "deterministic_fallback_bedrock_unavailable"
    assert "fallback_reason" in plan
    assert plan["numbers_verified"] is True
    assert plan["total_facts_checked"] > 0
    assert len(plan["ranked_options"]) == 3
    assert all("feasibility" in o and "buffer_min" in o and "gate_hint" in o for o in plan["ranked_options"])
    assert len(plan["sms_digest"]) <= 160
    assert "हिंदी:" in plan["whatsapp_share_text"]
    assert plan["alert_expiry"]["valid_until_ist"] == "23:10 IST"
    assert plan["tdr_advisory"]["eligible_status"] == "LIKELY_ELIGIBLE_LINKED_PNR"
    assert len(plan["hindi_brief"]) > 10
    assert audits and audits[0]["decision"] == "ALLOW"


def test_build_rescue_plan_rejects_hallucinated_bedrock_output():
    fake_strands = types.ModuleType("strands")
    fake_models = types.ModuleType("strands.models")

    def _tool_dec(fn):
        return fn

    class _FakeBedrockModel:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class _FakeAgent:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

        def __call__(self, prompt):
            return json.dumps(
                {
                    "recommended_action": "Board hallucinated 99999 Express",
                    "english_brief": "Only 5% chance of missing, fare ₹5555 at 19:19.",
                    "hindi_brief": "99999 ट्रेन लें।",
                    "family_pickup_note": "Meet at 19:19.",
                    "ranked_options": [{"id": "ALT-TRAIN-12401", "fare_inr_est": 5555, "depart_hhmm": "19:19"}],
                }
            )

    fake_strands.Agent = _FakeAgent
    fake_strands.tool = _tool_dec
    fake_models.BedrockModel = _FakeBedrockModel

    trip = {"trip_id": "halluc-test", "hub_code": "NDLS", "destination": "DDN", "mobility": "elderly", "trip_active": True}
    risk = {"p_miss": 0.9374, "expected_margin_min": -37.1, "margin_std_min": 24.1, "state": "RED"}
    fog = {"imd_band": "VERY_DENSE_FOG", "visibility_m": 48, "observed_hour_ist": "2026-12-20T22:00"}

    with patch.dict(sys.modules, {"strands": fake_strands, "strands.models": fake_models}):
        plan = build_rescue_plan(trip, risk, fog)

    assert plan["plan_source"] == "deterministic_fallback_unverified_output"
    assert plan["numbers_verified"] is True
    assert plan["rejected_unverified_tokens"]
    assert len(plan["sms_digest"]) <= 160


def test_weather_client_graceful_fallback_on_network_null_and_short_arrays():
    clear_weather_cache()
    with patch("urllib.request.urlopen", side_effect=OSError("network down")):
        res = fetch_corridor_weather(28.6429, 77.2191, timeout=1.0)
    assert res["ok"] is False
    assert res["source_badge"] == "WEATHER_FALLBACK"

    null_payload = {
        "hourly": {
            "time": ["2026-12-20T05:00"],
            "visibility": [None],
            "temperature_2m": [6.5],
            "dew_point_2m": [6.2],
            "wind_speed_10m": [3.0],
            "weather_code": [48],
        }
    }
    with patch("urllib.request.urlopen", return_value=_FakeResp(null_payload)):
        res_null = fetch_corridor_weather(28.6429, 77.2191, target_hour_iso="2026-12-20T05:00")
    assert res_null["ok"] is False
    assert res_null["source_badge"] == "WEATHER_FALLBACK"

    short_payload = {
        "hourly": {
            "time": ["2026-12-20T05:00", "2026-12-20T06:00"],
            "visibility": [180.0],
            "temperature_2m": [6.5, 7.1],
            "dew_point_2m": [6.2, 6.4],
            "wind_speed_10m": [3.0, 4.2],
            "weather_code": [48, 45],
        }
    }
    with patch("urllib.request.urlopen", return_value=_FakeResp(short_payload)):
        res_short = fetch_corridor_weather(28.6429, 77.2191, target_hour_iso="2026-12-20T06:00")
    assert res_short["ok"] is False
    assert res_short["source_badge"] == "WEATHER_FALLBACK"


def test_weather_client_exact_and_nearest_hour_ist_visibility():
    clear_weather_cache()
    fake_payload = {
        "hourly": {
            "time": ["2026-12-20T00:00", "2026-12-20T05:00", "2026-12-20T06:00"],
            "visibility": [2500.0, 180.0, 620.0],
            "temperature_2m": [8.0, 6.5, 7.1],
            "dew_point_2m": [6.0, 6.2, 6.4],
            "wind_speed_10m": [5.0, 3.0, 4.2],
            "weather_code": [2, 48, 45],
        }
    }
    with patch("urllib.request.urlopen", return_value=_FakeResp(fake_payload)):
        exact = fetch_corridor_weather(28.6429, 77.2191, target_hour_iso="2026-12-20T06:00")
    assert exact["ok"] is True
    assert exact["visibility_m"] == 620.0
    assert exact["matched_exact_hour"] is True

    # Missing exact hour (05:25) should pick 05:00 (nearest), NOT index 0 midnight (00:00)
    with patch("urllib.request.urlopen", return_value=_FakeResp(fake_payload)):
        nearest = fetch_corridor_weather(28.6429, 77.2191, target_hour_iso="2026-12-20T05:25")
    assert nearest["ok"] is True
    assert nearest["observed_hour_ist"] == "2026-12-20T05:00"
    assert nearest["visibility_m"] == 180.0
    assert nearest["matched_exact_hour"] is False


def test_rescue_plan_telemetry_fallback_and_bedrock_cost_receipt():
    from kohrarelay.rescue_agent import estimate_bedrock_cost_usd

    trip = {
        "trip_id": "tel-trip",
        "hub_code": "NDLS",
        "destination": "DDN",
        "mobility": "elderly",
        "trip_active": True,
    }
    risk = {"p_miss": 0.9374, "expected_margin_min": -37.1, "margin_std_min": 24.1, "state": "RED"}
    fog = {"imd_band": "VERY_DENSE_FOG", "visibility_m": 48, "observed_hour_ist": "2026-12-20T22:50"}

    # Fallback path: zero cost, null tokens, non-negative latency_ms
    fb = build_rescue_plan(trip, risk, fog)
    tel = fb["telemetry"]
    assert isinstance(tel["latency_ms"], int) and tel["latency_ms"] >= 0
    assert tel["input_tokens"] is None
    assert tel["output_tokens"] is None
    assert tel["est_cost_usd"] == 0.0
    assert tel["model_id"] is None
    assert tel["is_fallback"] is True
    assert [t["step"] for t in fb["trace"]] == [
        "Risk Engine",
        "Cedar Guard",
        "Tool: alternates",
        "Verifier",
        "Model/Fallback",
    ]

    # Audited pricing unit checks
    assert estimate_bedrock_cost_usd("global.amazon.nova-2-lite-v1:0", 1_000_000, 1_000_000, False) == 2.8
    assert estimate_bedrock_cost_usd("apac.amazon.nova-lite-v1:0", 1_000_000, 1_000_000, False) == 0.3
    assert estimate_bedrock_cost_usd("global.amazon.nova-2-lite-v1:0", None, None, False) is None
    assert estimate_bedrock_cost_usd(None, None, None, True) == 0.0

    # Valid Strands/Bedrock mock WITH token usage metrics
    alts = filter_alternates("NDLS", "DDN", "elderly", limit=3)
    top = alts[0]
    valid_json = json.dumps(
        {
            "recommended_action": f"Hold {top['id']} at {top['depart_hhmm']}",
            "english_brief": f"Risk 94%. Backup {top['service_name']} {top['depart_hhmm']} ₹{top['fare_inr_est']}.",
            "hindi_brief": f"जोखिम 94% है। {top['depart_hhmm']} की सेवा रखें।",
            "family_pickup_note": f"Backup departs {top['depart_hhmm']}.",
            "ranked_options": alts,
        }
    )

    class _FakeMetrics:
        def __init__(self, usage):
            self.accumulated_usage = usage

    class _FakeResult:
        def __init__(self, text, usage=None):
            self._text = text
            self.metrics = _FakeMetrics(usage) if usage is not None else None

        def __str__(self):
            return self._text

    fake_strands = types.ModuleType("strands")
    fake_models = types.ModuleType("strands.models")
    fake_strands.tool = lambda fn: fn

    class _FakeBedrockModel:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

    class _AgentWithUsage:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

        def __call__(self, prompt):
            return _FakeResult(valid_json, {"inputTokens": 1200, "outputTokens": 400})

    fake_strands.Agent = _AgentWithUsage
    fake_models.BedrockModel = _FakeBedrockModel

    with patch.dict(sys.modules, {"strands": fake_strands, "strands.models": fake_models}):
        ok_plan = build_rescue_plan(trip, risk, fog)

    ok_tel = ok_plan["telemetry"]
    assert ok_tel["is_fallback"] is False
    assert ok_tel["model_id"] == "global.amazon.nova-2-lite-v1:0"
    assert ok_tel["input_tokens"] == 1200
    assert ok_tel["output_tokens"] == 400
    # (1200 * 0.30 + 400 * 2.50) / 1_000_000 = 0.00136
    assert ok_tel["est_cost_usd"] == 0.00136

    # Valid Strands/Bedrock mock WITHOUT metrics safely defaults to None
    class _AgentNoUsage:
        def __init__(self, **kwargs):
            self.kwargs = kwargs

        def __call__(self, prompt):
            return _FakeResult(valid_json, None)

    fake_strands.Agent = _AgentNoUsage
    with patch.dict(sys.modules, {"strands": fake_strands, "strands.models": fake_models}):
        no_usage_plan = build_rescue_plan(trip, risk, fog)

    nu_tel = no_usage_plan["telemetry"]
    assert nu_tel["is_fallback"] is False
    assert nu_tel["input_tokens"] is None
    assert nu_tel["output_tokens"] is None
    assert nu_tel["est_cost_usd"] is None
