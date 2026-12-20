"""Golden-value & new deterministic feature tests for KohraRelay risk engine."""

import ast
import json
import sys
from pathlib import Path

import pytest

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
DATA_DIR = Path(__file__).resolve().parents[1] / "data"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from kohrarelay.risk_engine import (
    build_alert_expiry,
    compute_connection_risk,
    compute_counterfactual_matrix,
    compute_fog_severity,
    compute_tdr_advisory,
    evaluate_alternate_feasibility,
    evaluate_hysteresis_state,
    resolve_mobility_multiplier,
)

# Bhopal -> NDLS -> Dehradun golden parameters
LAYOVER_MIN = 85.0
BASE_TRANSFER_MIN = 18.0
TRANSFER_STD_MIN = 6.0
MOBILITY = 1.5


def test_risk_engine_has_zero_aws_imports():
    """Enforce the pure deterministic core invariant: ONLY `math` may be imported."""
    engine_path = SRC_DIR / "kohrarelay" / "risk_engine.py"
    tree = ast.parse(engine_path.read_text(encoding="utf-8"))
    imports = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imports.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom) and node.module:
            imports.add(node.module.split(".")[0])
    assert imports == {"math"}, f"Unexpected imports in risk_engine.py: {imports}"


def test_golden_dec17_four_checkpoint_replay():
    # Step 1 · Gwalior (GWL)
    fog1 = compute_fog_severity(850, 9.2, 7.8, 7.0, 2)
    risk1 = compute_connection_risk(
        LAYOVER_MIN, 12, 5, 310, fog1["severity"], BASE_TRANSFER_MIN, TRANSFER_STD_MIN, MOBILITY
    )
    hys1 = evaluate_hysteresis_state("GREEN", risk1["p_miss"], 5, 250)
    assert fog1["severity"] == 0.2232
    assert fog1["imd_band"] == "SHALLOW_FOG"
    assert risk1["p_miss"] == 0.0016
    assert risk1["expected_margin_min"] == 38.1
    assert risk1["p10_margin_min"] == 21.5
    assert hys1["new_state"] == "GREEN"
    assert hys1["trigger_rescue_workflow"] is False

    # Step 2 · Agra Cantt (AGC)
    fog2 = compute_fog_severity(320, 7.0, 6.2, 4.5, 45)
    risk2 = compute_connection_risk(
        LAYOVER_MIN, 28, 25, 195, fog2["severity"], BASE_TRANSFER_MIN, TRANSFER_STD_MIN, MOBILITY
    )
    hys2 = evaluate_hysteresis_state(hys1["new_state"], risk2["p_miss"], 25, 160)
    assert fog2["severity"] == 0.6512
    assert fog2["imd_band"] == "MODERATE_FOG"
    assert risk2["p_miss"] == 0.4482
    assert risk2["expected_margin_min"] == 2.5
    assert risk2["p10_margin_min"] == -22.2
    assert hys2["new_state"] == "AMBER"
    assert hys2["trigger_rescue_workflow"] is False

    # Step 3 · Mathura Jn (MTJ)
    fog3 = compute_fog_severity(48, 5.1, 5.0, 2.0, 48)
    risk3 = compute_connection_risk(
        LAYOVER_MIN, 58, 52, 141, fog3["severity"], BASE_TRANSFER_MIN, TRANSFER_STD_MIN, MOBILITY
    )
    hys3 = evaluate_hysteresis_state(hys2["new_state"], risk3["p_miss"], 52, 95)
    assert fog3["severity"] == 0.9611
    assert fog3["imd_band"] == "VERY_DENSE_FOG"
    assert risk3["p_miss"] == 0.9374
    assert risk3["expected_margin_min"] == -37.1
    assert risk3["p10_margin_min"] == -68.0
    assert hys3["new_state"] == "RED"
    assert hys3["trigger_rescue_workflow"] is True

    # Step 4 · Palwal (PWL, 38m stale -> RED HELD!)
    fog4 = compute_fog_severity(240, 6.0, 5.4, 4.0, 45)
    risk4 = compute_connection_risk(
        LAYOVER_MIN, 38, 38, 60, fog4["severity"], BASE_TRANSFER_MIN, TRANSFER_STD_MIN, MOBILITY
    )
    hys4 = evaluate_hysteresis_state(hys3["new_state"], risk4["p_miss"], 38, 75)
    assert fog4["severity"] == 0.7182
    assert fog4["imd_band"] == "MODERATE_FOG"
    assert risk4["p_miss"] == 0.2642
    assert risk4["expected_margin_min"] == 10.1
    assert risk4["p10_margin_min"] == -10.4
    assert hys4["new_state"] == "RED"
    assert hys4["trigger_rescue_workflow"] is False


def test_cnb_ndls_umb_replay_fixture_transitions():
    replay = json.loads((DATA_DIR / "cnb_ndls_umb_replay.json").read_text(encoding="utf-8"))
    trip = replay["trip"]
    assert len(replay["checkpoints"]) == 4

    states = []
    prev = "GREEN"
    for cp in replay["checkpoints"]:
        w = cp["weather"]
        fog = compute_fog_severity(w["visibility_m"], w["temp_c"], w["dew_point_c"], w["wind_kmh"], w["weather_code"])
        risk = compute_connection_risk(
            trip["layover_min"],
            cp["reported_delay_min"],
            cp["telemetry_age_min"],
            cp["remaining_distance_km"],
            fog["severity"],
            trip["station_base_transfer_min"],
            trip["station_transfer_std_min"],
            trip["mobility_multiplier"],
        )
        hys = evaluate_hysteresis_state(prev, risk["p_miss"], cp["telemetry_age_min"], cp["minutes_to_leg2_cutoff"])
        states.append(hys["new_state"])
        prev = hys["new_state"]
    assert states == ["GREEN", "AMBER", "RED", "RED"]

    fresh = replay["fresh_ping_demo"]
    fw = fresh["weather"]
    ffog = compute_fog_severity(fw["visibility_m"], fw["temp_c"], fw["dew_point_c"], fw["wind_kmh"], fw["weather_code"])
    frisk = compute_connection_risk(
        trip["layover_min"],
        fresh["reported_delay_min"],
        fresh["telemetry_age_min"],
        fresh["remaining_distance_km"],
        ffog["severity"],
        trip["station_base_transfer_min"],
        trip["station_transfer_std_min"],
        trip["mobility_multiplier"],
    )
    fhys = evaluate_hysteresis_state("RED", frisk["p_miss"], fresh["telemetry_age_min"], fresh["minutes_to_leg2_cutoff"])
    assert fhys["new_state"] == "AMBER"


def test_palwal_fresh_ping_releases_lock():
    fog4 = compute_fog_severity(240, 6.0, 5.4, 4.0, 45)
    risk4_fresh = compute_connection_risk(
        LAYOVER_MIN, 38, 15, 60, fog4["severity"], BASE_TRANSFER_MIN, TRANSFER_STD_MIN, MOBILITY
    )
    hys = evaluate_hysteresis_state("RED", risk4_fresh["p_miss"], 15, 75)
    assert risk4_fresh["p_miss"] < 0.48
    assert hys["new_state"] == "AMBER"
    assert hys["state_changed"] is True
    assert hys["trigger_rescue_workflow"] is False


def test_fogpass_inactive_increases_fog_delay_and_risk():
    active = compute_connection_risk(LAYOVER_MIN, 40, 20, 141, 0.9611, BASE_TRANSFER_MIN, TRANSFER_STD_MIN, MOBILITY, fogpass_active=True)
    inactive = compute_connection_risk(LAYOVER_MIN, 40, 20, 141, 0.9611, BASE_TRANSFER_MIN, TRANSFER_STD_MIN, MOBILITY, fogpass_active=False)
    assert active["fogpass_active"] is True
    assert inactive["fogpass_active"] is False
    assert inactive["expected_extra_fog_delay_min"] > active["expected_extra_fog_delay_min"]
    assert inactive["expected_extra_fog_delay_min"] == pytest.approx(active["expected_extra_fog_delay_min"] * 1.25, abs=0.2)
    assert inactive["p_miss"] > active["p_miss"]


def test_input_validation_and_clamping_guards():
    # Negative fog severity / distance / age clamp safely instead of raising TypeError on complex numbers
    res = compute_connection_risk(LAYOVER_MIN, 10, -15, -50, -0.5, BASE_TRANSFER_MIN, TRANSFER_STD_MIN, MOBILITY)
    assert 0.0 <= res["p_miss"] <= 1.0
    assert res["expected_extra_fog_delay_min"] == 0.0

    # Reject bool/NaN/Inf
    with pytest.raises(ValueError):
        resolve_mobility_multiplier(True)
    with pytest.raises(ValueError):
        resolve_mobility_multiplier(float("nan"))
    with pytest.raises(ValueError):
        resolve_mobility_multiplier(float("inf"))
    with pytest.raises(ValueError):
        compute_fog_severity(float("nan"), 7.0, 6.0, 3.0, 45)

    # Lowercase prev_state normalizes; unknown non-empty fails safe to RED
    assert evaluate_hysteresis_state("red", 0.1, 30, 60)["new_state"] == "RED"
    assert evaluate_hysteresis_state("BOGUS_STATE", 0.05, 5, 200)["new_state"] == "RED"


def test_hysteresis_edge_cases():
    s1 = evaluate_hysteresis_state("GREEN", 0.55, 10, 90)
    assert s1["new_state"] == "RED"
    assert s1["trigger_rescue_workflow"] is True

    s2 = evaluate_hysteresis_state("AMBER", 0.25, 10, 120)
    assert s2["new_state"] == "AMBER"
    assert s2["state_changed"] is False

    s3 = evaluate_hysteresis_state("AMBER", 0.22, 10, 120)
    assert s3["new_state"] == "GREEN"
    assert s3["state_changed"] is True

    s4 = evaluate_hysteresis_state("RED", 0.26, 20, 60)
    assert s4["new_state"] == "AMBER"
    assert s4["state_changed"] is True

    s5 = evaluate_hysteresis_state("RED", 0.05, 25, 60)
    assert s5["new_state"] == "RED"
    assert s5["state_changed"] is False


def test_counterfactual_matrix_shape_and_freshness_lock():
    matrix = compute_counterfactual_matrix(
        scheduled_layover_min=85,
        reported_delay_min=38,
        telemetry_age_min=38,
        remaining_distance_km=60,
        corridor_fog_severity=0.7182,
        station_base_transfer_min=18,
        station_transfer_std_min=6,
        minutes_to_leg2_cutoff=75,
    )
    assert matrix["mobilities"] == ["standard", "family_luggage", "elderly", "wheelchair"]
    assert matrix["layover_deltas_min"] == [-15, 0, 15, 30]
    assert len(matrix["cells"]) == 4
    assert all(len(row) == 4 for row in matrix["cells"])
    svf = matrix["stale_vs_fresh"]
    assert svf["stale_state"] == "RED"
    assert svf["fresh_state"] == "AMBER"
    assert svf["freshness_lock_active"] is True
    # Tighter mobility & shorter layover should have >= risk than standard & longer layover
    assert matrix["cells"][3][0]["p_miss"] >= matrix["cells"][0][3]["p_miss"]


def test_tdr_advisory_linked_vs_unlinked():
    linked = compute_tdr_advisory(linked_pnr=True, leg1_delay_min=190, p_miss=0.92, ticket_fare_inr=1450)
    assert linked["eligible_status"] == "LIKELY_ELIGIBLE_LINKED_PNR"
    assert linked["estimated_refund_inr"] == 1450
    assert linked["clerkage_inr"] == 0
    assert "not official" in linked["disclaimer"].lower()

    unlinked = compute_tdr_advisory(linked_pnr=False, leg1_delay_min=190, p_miss=0.92, ticket_fare_inr=1450, leg2_delay_min=20)
    assert unlinked["eligible_status"] == "UNLINKED_NO_CONNECTION_REFUND"
    assert unlinked["estimated_refund_inr"] == 0

    unlinked_leg2_late = compute_tdr_advisory(linked_pnr=False, leg1_delay_min=190, p_miss=0.92, ticket_fare_inr=1450, leg2_delay_min=200)
    assert unlinked_leg2_late["eligible_status"] == "LEG2_DELAY_REFUND_ELIGIBLE"
    assert unlinked_leg2_late["estimated_refund_inr"] == 1450


def test_build_alert_expiry_rollover_and_fallback():
    exp = build_alert_expiry("2026-12-20T23:50", valid_minutes=20, risk_state="RED")
    assert exp["valid_until_ist"] == "00:10 IST"
    assert exp["validity_window_min"] == 20
    assert "00:10 IST" in exp["is_expired_demo_label"]

    fallback = build_alert_expiry(None, valid_minutes=25, risk_state="AMBER")
    assert fallback["valid_until_ist"] == "T+25m IST"


def test_evaluate_alternate_feasibility_enrich_without_mutation():
    opts = json.loads((DATA_DIR / "alternate_services.json").read_text(encoding="utf-8"))[:3]
    original_keys = set(opts[0].keys())
    enriched = evaluate_alternate_feasibility(opts, expected_margin_min=-37.1, margin_std_min=24.1, hub_code="NDLS", mobility_multiplier=1.5)
    assert set(opts[0].keys()) == original_keys
    assert len(enriched) == 3
    by_id = {e["id"]: e for e in enriched}
    assert by_id["ALT-TRAIN-12401"]["feasibility"] == "MAKEABLE"
    assert by_id["ALT-BUS-ISBT-01"]["feasibility"] == "TIGHT"
    assert by_id["ALT-TRAIN-14041"]["feasibility"] == "AT_RISK"
    assert all("gate_hint" in e and e["gate_hint"] for e in enriched)
