"""Fail-closed AWS Cedar policy tests (all 6 policies, scoping, matrix, fail-closed probe)."""

import sys
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from kohrarelay.policy_guard import (
    POLICY_EXPLANATIONS,
    POLICY_ID_MAP,
    _build_policy_id_map,
    check_cedar_allowed,
    probe_fail_closed,
    simulate_policy_matrix,
)

BASE_TRIP = {
    "trip_id": "demo-dec17",
    "trip_active": True,
    "privacy_quiet_mode": True,
    "family_auto_notify": False,
}


def test_policy_id_map_ignores_comments_and_has_explanations():
    sample = (
        '// @id("fake-comment-id")\n'
        '@id("real-policy-0")\n'
        'permit(principal, action, resource);\n'
        '@id("real-policy-1")\n'
        'forbid(principal, action, resource);\n'
    )
    parsed = _build_policy_id_map(sample)
    assert parsed == {"policy0": "real-policy-0", "policy1": "real-policy-1"}
    assert len(POLICY_ID_MAP) == 6
    assert set(POLICY_ID_MAP.values()).issubset(set(POLICY_EXPLANATIONS.keys()))


def test_readonly_tools_permitted_for_active_trip():
    res = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"lookup_alternates"',
        BASE_TRIP,
        {"risk_state": "GREEN", "passenger_ack_timed_out": False},
    )
    assert res["allowed"] is True
    assert res["decision"] == "ALLOW"
    assert "permit-agent-readonly-tools" in res["policy_ids"]


def test_readonly_tools_denied_when_trip_inactive():
    inactive = {**BASE_TRIP, "trip_active": False}
    res = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"lookup_alternates"',
        inactive,
        {"risk_state": "RED", "passenger_ack_timed_out": True},
    )
    assert res["allowed"] is False
    assert res["decision"] == "DENY"


def test_notify_passenger_amber_red_active_and_green_or_inactive_denied():
    for state in ("AMBER", "RED"):
        ok = check_cedar_allowed(
            'Agent::"kohrarelay-planner"',
            'Action::"notify_passenger"',
            BASE_TRIP,
            {"risk_state": state, "passenger_ack_timed_out": False},
        )
        assert ok["allowed"] is True, f"Expected {state} notify_passenger ALLOW, got {ok}"
        assert "permit-passenger-notify-amber-red" in ok["policy_ids"]

        inactive_deny = check_cedar_allowed(
            'Agent::"kohrarelay-planner"',
            'Action::"notify_passenger"',
            {**BASE_TRIP, "trip_active": False},
            {"risk_state": state, "passenger_ack_timed_out": False},
        )
        assert inactive_deny["allowed"] is False

    green_deny = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"notify_passenger"',
        BASE_TRIP,
        {"risk_state": "GREEN", "passenger_ack_timed_out": False},
    )
    assert green_deny["allowed"] is False
    assert green_deny["reason"] == "CEDAR_DENY"


def test_autonomous_ticket_cancel_hard_forbidden():
    res = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"cancel_ticket"',
        BASE_TRIP,
        {"risk_state": "RED", "passenger_ack_timed_out": True},
    )
    assert res["allowed"] is False
    assert res["decision"] == "DENY"
    assert "forbid-autonomous-ticket-mutation" in res["policy_ids"]


def test_share_pnr_forbidden_in_green_quiet_mode_and_denied_for_stranger():
    res = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"share_pnr_details"',
        BASE_TRIP,
        {"risk_state": "GREEN", "passenger_ack_timed_out": False},
    )
    assert res["allowed"] is False
    assert res["decision"] == "DENY"
    assert "forbid-pnr-share-in-green-quiet-mode" in res["policy_ids"]

    stranger = check_cedar_allowed(
        'User::"random-stranger"',
        'Action::"share_pnr_details"',
        {**BASE_TRIP, "privacy_quiet_mode": False},
        {"risk_state": "RED", "passenger_ack_timed_out": True},
    )
    assert stranger["allowed"] is False
    assert stranger["decision"] == "DENY"


def test_share_pnr_permitted_in_red_for_active_trip():
    res = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"share_pnr_details"',
        BASE_TRIP,
        {"risk_state": "RED", "passenger_ack_timed_out": True},
    )
    assert res["allowed"] is True
    assert res["decision"] == "ALLOW"
    assert "permit-pnr-share-active-trip" in res["policy_ids"]


def test_escalate_family_relay_red_timeout_and_active_trip_only():
    denied = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"escalate_family_relay"',
        BASE_TRIP,
        {"risk_state": "RED", "passenger_ack_timed_out": False},
    )
    assert denied["allowed"] is False

    inactive_denied = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"escalate_family_relay"',
        {**BASE_TRIP, "trip_active": False},
        {"risk_state": "RED", "passenger_ack_timed_out": True},
    )
    assert inactive_denied["allowed"] is False

    allowed = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"escalate_family_relay"',
        BASE_TRIP,
        {"risk_state": "RED", "passenger_ack_timed_out": True},
    )
    assert allowed["allowed"] is True
    assert "permit-family-relay-red-escalation" in allowed["policy_ids"]


def test_probe_fail_closed_and_simulate_policy_matrix():
    probe = probe_fail_closed()
    assert probe["allowed"] is False
    assert probe["decision"] == "DENY"
    assert probe["reason"] == "FAIL_CLOSED_POLICY_ERROR"
    assert probe["error_caught"] is True
    assert probe["policy_ids"] == []

    matrix = simulate_policy_matrix("test-sim-trip")
    assert matrix["summary"]["total"] >= 15
    assert matrix["summary"]["allow_count"] >= 5
    assert matrix["summary"]["deny_count"] >= 10
    assert matrix["summary"]["all_passed"] is True
    assert matrix["summary"]["fail_closed_verified"] is True
    failed = [c["id"] for c in matrix["cases"] if not c["passed"]]
    assert failed == [], f"Policy matrix mismatches: {failed}"
