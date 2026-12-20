"""Step Functions Standard workflow task handlers (5-state rescue & escalation)."""

from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone
from typing import Any

from kohrarelay.events_publisher import publish_trip_event
from kohrarelay.policy_guard import check_cedar_allowed
from kohrarelay.rescue_agent import build_rescue_plan
from kohrarelay.store import DynamoStore
from kohrarelay.voice_brief import synthesize_and_upload_voice_briefs

logger = logging.getLogger(__name__)

AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
ALERTS_TOPIC_ARN = os.getenv("ALERTS_TOPIC_ARN", "")
ACK_TIMEOUT_SEC = int(float(os.getenv("ACK_TIMEOUT_SEC", "90")))
ESCALATION_TIMEOUT_SEC = int(float(os.getenv("ESCALATION_TIMEOUT_SEC", "180")))

_SFN_CLIENTS: dict[str, Any] = {}
_SNS_CLIENTS: dict[str, Any] = {}
_CW_CLIENTS: dict[str, Any] = {}


def _get_sfn_client(region: str = AWS_REGION) -> Any:
    if region not in _SFN_CLIENTS:
        import boto3  # type: ignore[import-untyped]

        _SFN_CLIENTS[region] = boto3.client("stepfunctions", region_name=region)
    return _SFN_CLIENTS[region]


def _get_sns_client(region: str = AWS_REGION) -> Any:
    if region not in _SNS_CLIENTS:
        import boto3  # type: ignore[import-untyped]

        _SNS_CLIENTS[region] = boto3.client("sns", region_name=region)
    return _SNS_CLIENTS[region]


def _get_cw_client(region: str = AWS_REGION) -> Any:
    if region not in _CW_CLIENTS:
        import boto3  # type: ignore[import-untyped]

        _CW_CLIENTS[region] = boto3.client("cloudwatch", region_name=region)
    return _CW_CLIENTS[region]


def _publish_sns(subject: str, message: str) -> None:
    if not ALERTS_TOPIC_ARN:
        return
    try:
        sns = _get_sns_client(AWS_REGION)
        sns.publish(TopicArn=ALERTS_TOPIC_ARN, Subject=subject[:98], Message=message)
    except Exception:
        pass


def _emit_metric(name: str, value: float, unit: str = "Count", dimensions: list[dict[str, str]] | None = None) -> None:
    try:
        cw = _get_cw_client(AWS_REGION)
        cw.put_metric_data(
            Namespace="KohraRelay",
            MetricData=[
                {
                    "MetricName": name,
                    "Value": value,
                    "Unit": unit,
                    "Dimensions": dimensions or [],
                }
            ],
        )
    except Exception:
        pass


def _send_task_failure(task_token: str, error: str, cause: str) -> None:
    try:
        sfn = _get_sfn_client(AWS_REGION)
        sfn.send_task_failure(
            taskToken=task_token,
            error=error[:256],
            cause=cause[:32768],
        )
    except Exception:
        logger.exception("Failed to call send_task_failure error=%s", error)


def generate_rescue_plan_and_voice(event: dict[str, Any], context: Any) -> dict[str, Any]:  # noqa: ARG001
    store = DynamoStore()
    trip_id = str(event["tripId"])
    rescue_id = str(event["rescueId"])
    # Read fresh trip state from DynamoDB so policy checks see latest attributes; fail closed if missing.
    trip = store.get_trip(trip_id) or {"trip_id": trip_id, "trip_active": False}
    event_trip = event.get("trip") or {}
    if "linked_pnr" in event_trip and "linked_pnr" not in trip:
        trip["linked_pnr"] = bool(event_trip["linked_pnr"])
    risk = dict(event["risk"])
    fog = dict(event["fog"])

    def _write_audit(row: dict[str, Any]) -> None:
        store.put_audit(trip_id, row)
        _emit_metric("CedarDecision", 1.0, dimensions=[{"Name": "Decision", "Value": row["decision"]}])

    plan = build_rescue_plan(trip, risk, fog, audit_writer=_write_audit)
    _emit_metric(
        "BedrockPlanSource",
        1.0,
        dimensions=[{"Name": "PlanSource", "Value": str(plan.get("plan_source", "unknown"))}],
    )

    voice = synthesize_and_upload_voice_briefs(
        trip=trip,
        rescue_id=rescue_id,
        english_brief=str(plan.get("english_brief", "")),
        hindi_brief=str(plan.get("hindi_brief", "")),
        risk_state=str(risk.get("state", "RED")),
        audit_writer=_write_audit,
    )
    polly_chars = int(voice.get("polly_chars") or 0)
    polly_est_cost_usd = float(voice.get("polly_est_cost_usd") or 0.0)
    if isinstance(plan.get("telemetry"), dict):
        plan["telemetry"]["polly_chars"] = polly_chars
        plan["telemetry"]["polly_est_cost_usd"] = polly_est_cost_usd
    else:
        plan["polly_chars"] = polly_chars
        plan["polly_est_cost_usd"] = polly_est_cost_usd

    if isinstance(plan.get("trace"), list):
        voice_status = str(voice.get("voice_status", "unknown"))
        plan["trace"].append(
            {
                "step": "Polly",
                "status": "ok" if "ready" in voice_status else ("warn" if "partial" in voice_status else "skipped"),
                "detail": voice_status,
            }
        )

    store.update_rescue(
        trip_id,
        rescue_id,
        {
            "status": "PLAN_READY",
            "plan_json": plan,
            "plan_source": plan.get("plan_source"),
            "audio_s3_key_en": voice.get("audio_s3_key_en"),
            "audio_s3_key_hi": voice.get("audio_s3_key_hi"),
            "voice_status": voice.get("voice_status"),
            "polly_chars": polly_chars,
            "polly_est_cost_usd": polly_est_cost_usd,
            "ack_timeout_sec": ACK_TIMEOUT_SEC,
        },
    )
    return {"plan": plan, "voice": voice}


def notify_passenger_wait_for_ack(event: dict[str, Any], context: Any) -> dict[str, Any]:  # noqa: ARG001
    """Invoked with WAIT_FOR_TASK_TOKEN — strictly gates notifications on Cedar ALLOW."""
    store = DynamoStore()
    trip_id = str(event["tripId"])
    rescue_id = str(event["rescueId"])
    task_token = str(event["taskToken"])
    plan_result = event.get("planResult") or {}
    plan = plan_result.get("plan") or {}
    trip = store.get_trip(trip_id) or {"trip_id": trip_id, "trip_active": False, "risk_state": "GREEN"}
    live_risk_state = str(trip.get("risk_state") or "GREEN").strip().upper()

    decision = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"notify_passenger"',
        trip,
        {"risk_state": live_risk_state, "passenger_ack_timed_out": False},
    )
    store.put_audit(
        trip_id,
        {
            "principal": 'Agent::"kohrarelay-planner"',
            "action": 'Action::"notify_passenger"',
            "decision": decision["decision"],
            "policy_ids": decision["policy_ids"],
            "reason": decision.get("reason", ""),
            "context_snapshot": {"risk_state": live_risk_state, "stage": "passenger_notify"},
        },
    )
    _emit_metric("CedarDecision", 1.0, dimensions=[{"Name": "Decision", "Value": decision["decision"]}])

    if not decision["allowed"]:
        cause = json.dumps(
            {
                "action": "notify_passenger",
                "reason": decision.get("reason", "CEDAR_DENY"),
                "policy_ids": decision.get("policy_ids", []),
            }
        )
        store.update_rescue(
            trip_id,
            rescue_id,
            {
                "status": "CEDAR_DENIED",
                "cedar_reason": decision.get("reason", "CEDAR_DENY"),
            },
            clear_task_token=True,
        )
        _send_task_failure(task_token, error="CedarDeniedError", cause=cause)
        return {
            "status": "cedar_denied",
            "allowed": False,
            "decision": decision["decision"],
            "reason": decision.get("reason", "CEDAR_DENY"),
        }

    opened_at = datetime.now(timezone.utc).isoformat()
    store.update_rescue(
        trip_id,
        rescue_id,
        {
            "status": "OPEN",
            "task_token": task_token,
            "opened_at": opened_at,
            "ack_timeout_sec": ACK_TIMEOUT_SEC,
        },
    )
    _publish_sns(
        f"KohraRelay RED Alert ({trip_id})",
        f"Action required: {plan.get('recommended_action', 'Review backup options')}\n\n"
        f"{plan.get('english_brief', '')}\n\n{plan.get('hindi_brief', '')}",
    )
    publish_trip_event(
        trip_id,
        {
            "event_type": "RESCUE_OPEN",
            "tripId": trip_id,
            "rescueId": rescue_id,
            "status": "OPEN",
            "plan_source": plan.get("plan_source"),
            "opened_at": opened_at,
            "ack_timeout_sec": ACK_TIMEOUT_SEC,
        },
    )
    return {"status": "waiting_passenger_ack", "allowed": True, "ack_timeout_sec": ACK_TIMEOUT_SEC}


def escalate_to_family_wait_for_ack(event: dict[str, Any], context: Any) -> dict[str, Any]:  # noqa: ARG001
    """Invoked on States.Timeout — enforces Cedar escalation policy & fails fast on DENY."""
    store = DynamoStore()
    trip_id = str(event["tripId"])
    rescue_id = str(event["rescueId"])
    task_token = str(event["taskToken"])
    plan_result = event.get("planResult") or {}
    plan = plan_result.get("plan") or {}
    trip = store.get_trip(trip_id) or {"trip_id": trip_id, "trip_active": False, "risk_state": "GREEN"}
    live_risk_state = str(trip.get("risk_state") or "GREEN").strip().upper()

    decision = check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"escalate_family_relay"',
        trip,
        {"risk_state": live_risk_state, "passenger_ack_timed_out": True},
    )
    store.put_audit(
        trip_id,
        {
            "principal": 'Agent::"kohrarelay-planner"',
            "action": 'Action::"escalate_family_relay"',
            "decision": decision["decision"],
            "policy_ids": decision["policy_ids"],
            "reason": decision.get("reason", ""),
            "context_snapshot": {"risk_state": live_risk_state, "passenger_ack_timed_out": True},
        },
    )
    _emit_metric("CedarDecision", 1.0, dimensions=[{"Name": "Decision", "Value": decision["decision"]}])

    if not decision["allowed"]:
        cause = json.dumps(
            {
                "action": "escalate_family_relay",
                "reason": decision.get("reason", "CEDAR_DENY"),
                "policy_ids": decision.get("policy_ids", []),
            }
        )
        store.update_rescue(
            trip_id,
            rescue_id,
            {
                "status": "ESCALATION_DENIED",
                "cedar_reason": decision.get("reason", "CEDAR_DENY"),
            },
            clear_task_token=True,
        )
        # Fail fast so Step Functions never stalls for 180s waiting on a denied escalation.
        _send_task_failure(task_token, error="CedarDeniedError", cause=cause)
        return {
            "escalated": False,
            "decision": decision["decision"],
            "reason": decision.get("reason", "CEDAR_DENY"),
        }

    escalated_at = datetime.now(timezone.utc).isoformat()
    store.update_rescue(
        trip_id,
        rescue_id,
        {
            "status": "ESCALATED",
            "task_token": task_token,
            "escalated_at": escalated_at,
            "ack_timeout_sec": ESCALATION_TIMEOUT_SEC,
        },
    )
    _publish_sns(
        f"KohraRelay FAMILY ESCALATION ({trip_id})",
        f"Passenger did not acknowledge within timeout.\n"
        f"Pickup Note: {plan.get('family_pickup_note', 'Hold station pickup until confirmed.')}",
    )
    publish_trip_event(
        trip_id,
        {
            "event_type": "ESCALATED_TO_FAMILY",
            "tripId": trip_id,
            "rescueId": rescue_id,
            "status": "ESCALATED",
            "family_pickup_note": plan.get("family_pickup_note"),
            "escalated_at": escalated_at,
            "ack_timeout_sec": ESCALATION_TIMEOUT_SEC,
        },
    )
    return {"escalated": True, "decision": decision["decision"]}


def _summarize_failsafe_reason(event: dict[str, Any]) -> str:
    for key in ("planError", "notifyError", "escalationError"):
        err = event.get(key)
        if isinstance(err, dict):
            code = str(err.get("Error") or err.get("error") or key)[:64]
            return f"{key}:{code}"
        if err:
            return f"{key}:{str(err)[:64]}"
    return "STATES_ALL_FAILSAFE"


def failsafe_broadcast_all(event: dict[str, Any], context: Any) -> dict[str, Any]:  # noqa: ARG001
    """States.ALL failsafe matching Suraksha's never-leave-a-traveler-unnotified pattern."""
    trip_id = str(event.get("tripId", "unknown"))
    rescue_id = str(event.get("rescueId", "unknown"))
    triggered_at = datetime.now(timezone.utc).isoformat()
    reason = _summarize_failsafe_reason(event)
    audit_persisted = False

    if trip_id != "unknown" and rescue_id != "unknown":
        try:
            store = DynamoStore()
            store.update_rescue(
                trip_id,
                rescue_id,
                {
                    "status": "FAILSAFE",
                    "failsafe_triggered_at": triggered_at,
                    "failsafe_reason": reason,
                },
                clear_task_token=True,
            )
            store.put_audit(
                trip_id,
                {
                    "principal": 'System::"kohrarelay-sfn"',
                    "action": 'Action::"failsafe_broadcast_all"',
                    "decision": "FAILSAFE",
                    "policy_ids": ["states-all-failsafe"],
                    "reason": reason,
                    "context_snapshot": {
                        "rescue_id": rescue_id,
                        "stage": "failsafe",
                        "triggered_at": triggered_at,
                    },
                },
            )
            audit_persisted = True
        except Exception:
            # Never block emergency broadcast if DynamoDB is degraded.
            pass

    _emit_metric("FailsafeTriggered", 1.0)
    _publish_sns(
        f"KohraRelay FAILSAFE ALERT ({trip_id})",
        f"Emergency failsafe triggered for rescue {rescue_id} ({reason}). "
        "Please verify passenger status and check alternate departures manually.",
    )
    publish_trip_event(
        trip_id,
        {
            "event_type": "FAILSAFE_BROADCAST",
            "tripId": trip_id,
            "rescueId": rescue_id,
            "status": "FAILSAFE",
            "failsafe_reason": reason,
            "failsafe_triggered_at": triggered_at,
        },
    )
    return {
        "failsafe_sent": True,
        "status": "FAILSAFE",
        "failsafe_reason": reason,
        "audit_persisted": audit_persisted,
    }


def close_rescue_incident(event: dict[str, Any], context: Any) -> dict[str, Any]:  # noqa: ARG001
    """Marks RESCUE#<id> CLOSED (preserving terminal DENY/FAILSAFE states), clears token & lock."""
    store = DynamoStore()
    trip_id = str(event["tripId"])
    rescue_id = str(event["rescueId"])
    rescue = store.get_rescue(trip_id, rescue_id) or {}
    existing_status = str(rescue.get("status") or "").upper()
    terminal_preserved = existing_status in ("CEDAR_DENIED", "ESCALATION_DENIED", "FAILSAFE")
    final_status = existing_status if terminal_preserved else "CLOSED"

    closed_at = datetime.now(timezone.utc)
    upd: dict[str, Any] = {"closed_at": closed_at.isoformat()}
    if not terminal_preserved:
        upd["status"] = "CLOSED"
    store.update_rescue(
        trip_id,
        rescue_id,
        upd,
        clear_task_token=True,
    )
    store.release_rescue_lock(trip_id)

    opened_str = rescue.get("opened_at")
    if opened_str:
        try:
            opened_dt = datetime.fromisoformat(str(opened_str))
            if opened_dt.tzinfo is None:
                opened_dt = opened_dt.replace(tzinfo=timezone.utc)
            end_str = rescue.get("acked_at")
            end_dt = closed_at
            if end_str:
                parsed_end = datetime.fromisoformat(str(end_str))
                if parsed_end.tzinfo is None:
                    parsed_end = parsed_end.replace(tzinfo=timezone.utc)
                end_dt = parsed_end
            elapsed_sec = max(0.0, (end_dt - opened_dt).total_seconds())
            _emit_metric("TimeToAcknowledgeSec", elapsed_sec, unit="Seconds")
        except (ValueError, TypeError):
            pass

    publish_trip_event(
        trip_id,
        {
            "event_type": "RESCUE_CLOSED",
            "tripId": trip_id,
            "rescueId": rescue_id,
            "status": final_status,
            "closed_at": closed_at.isoformat(),
        },
    )
    return {"closed": True, "rescueId": rescue_id, "status": final_status}
