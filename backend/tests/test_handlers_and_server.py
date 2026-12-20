"""Comprehensive unit tests for store, voice_brief, events_publisher, fixtures, handlers, and local_server."""

from __future__ import annotations

import json
import sys
import threading
import types
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import pytest
import requests

SRC_DIR = Path(__file__).resolve().parents[1] / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from kohrarelay import events_publisher, fixtures, local_server, store as store_mod, voice_brief
from kohrarelay.handlers import api_handler, monitor_handler, sfn_tasks_handler


def _make_fake_client_error(code: str) -> Exception:
    botocore_exc = types.ModuleType("botocore.exceptions")

    class ClientError(Exception):
        def __init__(self, error_response: dict[str, Any], operation_name: str = "op") -> None:
            self.response = error_response
            self.operation_name = operation_name
            super().__init__(str(error_response))

    botocore_exc.ClientError = ClientError  # type: ignore[attr-defined]
    sys.modules.setdefault("botocore", types.ModuleType("botocore"))
    sys.modules["botocore.exceptions"] = botocore_exc
    return ClientError({"Error": {"Code": code, "Message": code}}, "SendTaskSuccess")


def _install_fake_boto3(client_map: dict[str, Any] | None = None, resource_map: dict[str, Any] | None = None) -> None:
    fake_boto3 = types.ModuleType("boto3")
    c_map = client_map or {}
    r_map = resource_map or {}

    def _client(service: str, region_name: str | None = None) -> Any:  # noqa: ARG001
        if service not in c_map:
            c_map[service] = MagicMock()
        return c_map[service]

    def _resource(service: str, region_name: str | None = None) -> Any:  # noqa: ARG001
        return r_map[service]

    fake_boto3.client = _client  # type: ignore[attr-defined]
    fake_boto3.resource = _resource  # type: ignore[attr-defined]
    sys.modules["boto3"] = fake_boto3

    # Provide minimal Key condition expression helper for DynamoStore query tests
    cond_mod = types.ModuleType("boto3.dynamodb.conditions")

    class _Key:
        def __init__(self, name: str) -> None:
            self.name = name

        def eq(self, value: Any) -> tuple[str, str, Any]:
            return (self.name, "eq", value)

    cond_mod.Key = _Key  # type: ignore[attr-defined]
    sys.modules.setdefault("boto3.dynamodb", types.ModuleType("boto3.dynamodb"))
    sys.modules["boto3.dynamodb.conditions"] = cond_mod


# ---------------------------------------------------------------------------
# 1. store.py
# ---------------------------------------------------------------------------


def test_store_put_trip_protects_keys_and_omits_gsi_when_inactive() -> None:
    table = MagicMock()
    s = store_mod.DynamoStore(table=table)
    saved = s.put_trip(
        {
            "trip_id": "t-1",
            "PK": "EVIL#PK",
            "SK": "EVIL#SK",
            "GSI1PK": "EVIL#GSI",
            "trip_active": True,
        }
    )
    assert saved["PK"] == "TRIP#t-1"
    assert saved["SK"] == "META"
    assert saved["GSI1PK"] == "STATUS#ACTIVE"

    inactive = s.put_trip({"trip_id": "t-2", "trip_active": False, "GSI1PK": "STATUS#ACTIVE"})
    assert inactive["PK"] == "TRIP#t-2"
    assert "GSI1PK" not in inactive
    assert "GSI1SK" not in inactive


def test_store_pagination_and_clear_task_token_and_deactivate() -> None:
    _install_fake_boto3()
    table = MagicMock()
    table.query.side_effect = [
        {"Items": [{"PK": "TRIP#t1", "SK": "META", "trip_id": "t1"}], "LastEvaluatedKey": {"PK": "TRIP#t1", "SK": "META"}},
        {"Items": [{"PK": "TRIP#t1", "SK": "PING#2026-01-01T00:00:00Z", "step": 1}]},
        {"Items": [{"trip_id": "a1"}], "LastEvaluatedKey": {"GSI1PK": "STATUS#ACTIVE"}},
        {"Items": [{"trip_id": "a2"}, {"trip_id": "a3"}]},
    ]
    s = store_mod.DynamoStore(table=table)
    bundle = s.get_trip_bundle("t1")
    assert bundle is not None
    assert bundle["trip"]["trip_id"] == "t1"
    assert len(bundle["pings"]) == 1

    active = s.list_active_trips(limit=2)
    assert [x["trip_id"] for x in active] == ["a1", "a2"]

    s.update_rescue("t1", "r1", {"status": "ACKED", "task_token": "should-not-set"}, clear_task_token=True)
    call_kwargs = table.update_item.call_args.kwargs
    assert "REMOVE #tok" in call_kwargs["UpdateExpression"]
    assert call_kwargs["ExpressionAttributeNames"]["#tok"] == "task_token"
    assert "task_token" not in call_kwargs["ExpressionAttributeValues"].values()

    s.update_trip_state("t1", trip_active=False)
    trip_upd = table.update_item.call_args.kwargs
    assert "REMOVE #gsi1pk, #gsi1sk" in trip_upd["UpdateExpression"]


# ---------------------------------------------------------------------------
# 2. voice_brief.py
# ---------------------------------------------------------------------------


def test_voice_brief_sanitization_sentence_truncation_and_partial_upload(monkeypatch: pytest.MonkeyPatch) -> None:
    assert voice_brief.sanitize_key_segment("../../evil/trip id!") == "evil_trip_id"

    long_en = "First sentence here. " + ("Word " * 220) + "Final sentence."
    trunc_en = voice_brief.truncate_on_sentence_boundary(long_en, 120)
    assert len(trunc_en) <= 120
    assert trunc_en.endswith(".")

    long_hi = "पहला वाक्य यहाँ है। " + ("शब्द " * 100) + "अंतिम।"
    trunc_hi = voice_brief.truncate_on_sentence_boundary(long_hi, 80)
    assert len(trunc_hi) <= 80

    polly = MagicMock()
    s3 = MagicMock()
    ok_stream = MagicMock()
    ok_stream.read.return_value = b"MP3DATA"
    polly.synthesize_speech.side_effect = [
        {"AudioStream": ok_stream},
        RuntimeError("Polly Hindi transient failure"),
    ]
    voice_brief._POLLY_CLIENTS.clear()
    voice_brief._S3_CLIENTS.clear()
    monkeypatch.setattr(voice_brief, "AUDIO_BUCKET", "kohra-audio-test")
    monkeypatch.setattr(voice_brief, "_get_polly_client", lambda region: polly)
    monkeypatch.setattr(voice_brief, "_get_s3_client", lambda region: s3)

    res = voice_brief.synthesize_and_upload_voice_briefs(
        trip={"trip_id": "../trip/99", "trip_active": True},
        rescue_id="rsc/1",
        english_brief="Train delayed. Take backup Volvo.",
        hindi_brief="ट्रेन विलंबित है।",
        risk_state="RED",
    )
    assert res["voice_status"] == "polly_kajal_partial"
    assert res["audio_s3_key_en"] == "audio/trip_99/rsc_1_en.mp3"
    assert res["audio_s3_key_hi"] is None
    assert "hi-IN" in res["voice_error"]
    assert res["polly_chars"] == len("Train delayed. Take backup Volvo.")
    assert res["polly_est_cost_usd"] == round(res["polly_chars"] * 16.0 / 1_000_000.0, 6)


def test_voice_brief_caches_boto3_clients(monkeypatch: pytest.MonkeyPatch) -> None:
    voice_brief._POLLY_CLIENTS.clear()
    voice_brief._S3_CLIENTS.clear()
    polly_mock = MagicMock()
    s3_mock = MagicMock()
    client_calls: list[str] = []

    fake_boto3 = types.ModuleType("boto3")

    def _client(service: str, region_name: str | None = None) -> Any:  # noqa: ARG001
        client_calls.append(service)
        return polly_mock if service == "polly" else s3_mock

    fake_boto3.client = _client  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "boto3", fake_boto3)

    assert voice_brief._get_polly_client("ap-south-1") is voice_brief._get_polly_client("ap-south-1")
    assert voice_brief._get_s3_client("ap-south-1") is voice_brief._get_s3_client("ap-south-1")
    assert client_calls == ["polly", "s3"]


# ---------------------------------------------------------------------------
# 3. events_publisher.py & fixtures.py
# ---------------------------------------------------------------------------


def test_events_publisher_sanitizes_channel_and_uses_fast_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    assert events_publisher.DEFAULT_PUBLISH_TIMEOUT_SEC <= 2.5
    assert events_publisher.sanitize_channel_id("trip/1?x=2") == "trip_1_x_2"

    captured: dict[str, Any] = {}

    class _Resp:
        status = 200

        def read(self) -> bytes:
            return b'{"successful": []}'

        def __enter__(self) -> "_Resp":
            return self

        def __exit__(self, *args: Any) -> bool:
            return False

    def _urlopen(req: Any, timeout: float = 0) -> _Resp:
        captured["timeout"] = timeout
        captured["body"] = json.loads(req.data.decode("utf-8"))
        return _Resp()

    monkeypatch.setattr(events_publisher, "APPSYNC_HTTP_DOMAIN", "example.appsync-api.ap-south-1.amazonaws.com")
    monkeypatch.setattr(events_publisher, "APPSYNC_API_KEY", "test-key")
    monkeypatch.setattr(events_publisher.urllib.request, "urlopen", _urlopen)

    out = events_publisher.publish_trip_event("trip/bad?id=1", {"ok": True})
    assert out["published"] is True
    assert captured["timeout"] == 2.5
    assert captured["body"]["channel"] == "/trips/trip_bad_id_1"


def test_fixtures_supports_both_corridors() -> None:
    bpl = fixtures.load_replay("BPL-NDLS-DDN")
    assert bpl["trip"]["destination"] == "DDN"
    assert len(bpl["checkpoints"]) == 4

    cnb = fixtures.load_replay("CNB-NDLS-UMB")
    assert len(cnb["checkpoints"]) == 4


# ---------------------------------------------------------------------------
# 4. sfn_tasks_handler.py & monitor_handler.py
# ---------------------------------------------------------------------------


def test_sfn_notify_passenger_gates_on_cedar_deny(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    fake_store.get_trip.return_value = {"trip_id": "t1", "trip_active": False}
    fake_sfn = MagicMock()
    fake_sns = MagicMock()
    fake_evt = MagicMock()

    monkeypatch.setattr(sfn_tasks_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(sfn_tasks_handler, "_get_sfn_client", lambda region: fake_sfn)
    monkeypatch.setattr(sfn_tasks_handler, "_publish_sns", fake_sns)
    monkeypatch.setattr(sfn_tasks_handler, "publish_trip_event", fake_evt)
    monkeypatch.setattr(sfn_tasks_handler, "_emit_metric", lambda *a, **k: None)

    out = sfn_tasks_handler.notify_passenger_wait_for_ack(
        {"tripId": "t1", "rescueId": "r1", "taskToken": "tok-123", "planResult": {"plan": {}}},
        None,
    )
    assert out["allowed"] is False
    assert out["status"] == "cedar_denied"
    fake_sns.assert_not_called()
    fake_evt.assert_not_called()
    fake_sfn.send_task_failure.assert_called_once()
    assert fake_sfn.send_task_failure.call_args.kwargs["error"] == "CedarDeniedError"
    upd_kwargs = fake_store.update_rescue.call_args.kwargs
    assert upd_kwargs["clear_task_token"] is True


def test_sfn_notify_passenger_allows_and_persists_ack_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    fake_store.get_trip.return_value = {"trip_id": "t1", "trip_active": True, "risk_state": "RED"}
    fake_sns = MagicMock()
    fake_evt = MagicMock()

    monkeypatch.setattr(sfn_tasks_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(sfn_tasks_handler, "_publish_sns", fake_sns)
    monkeypatch.setattr(sfn_tasks_handler, "publish_trip_event", fake_evt)
    monkeypatch.setattr(sfn_tasks_handler, "_emit_metric", lambda *a, **k: None)
    monkeypatch.setattr(sfn_tasks_handler, "ACK_TIMEOUT_SEC", 90)

    out = sfn_tasks_handler.notify_passenger_wait_for_ack(
        {"tripId": "t1", "rescueId": "r1", "taskToken": "tok-abc", "planResult": {"plan": {"recommended_action": "Hold"}}},
        None,
    )
    assert out["allowed"] is True
    upd_updates = fake_store.update_rescue.call_args.args[2]
    assert upd_updates["status"] == "OPEN"
    assert upd_updates["ack_timeout_sec"] == 90
    fake_sns.assert_called_once()
    fake_evt.assert_called_once()


def test_sfn_escalate_fails_fast_when_cedar_denies(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    # privacy_quiet_mode=True & family_auto_notify=False & trip_active=False -> DENY
    fake_store.get_trip.return_value = {"trip_id": "t1", "trip_active": False, "family_auto_notify": False}
    fake_sfn = MagicMock()
    fake_sns = MagicMock()

    monkeypatch.setattr(sfn_tasks_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(sfn_tasks_handler, "_get_sfn_client", lambda region: fake_sfn)
    monkeypatch.setattr(sfn_tasks_handler, "_publish_sns", fake_sns)
    monkeypatch.setattr(sfn_tasks_handler, "publish_trip_event", lambda *a, **k: None)
    monkeypatch.setattr(sfn_tasks_handler, "_emit_metric", lambda *a, **k: None)

    out = sfn_tasks_handler.escalate_to_family_wait_for_ack(
        {"tripId": "t1", "rescueId": "r1", "taskToken": "tok-esc", "planResult": {"plan": {}}},
        None,
    )
    assert out["escalated"] is False
    fake_sns.assert_not_called()
    fake_sfn.send_task_failure.assert_called_once()
    assert fake_sfn.send_task_failure.call_args.kwargs["error"] == "CedarDeniedError"


def test_sfn_generate_plan_reads_fresh_trip_from_ddb(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    fresh_trip = {"trip_id": "t1", "hub_code": "NDLS", "destination": "DDN", "mobility": "wheelchair", "trip_active": True}
    fake_store.get_trip.return_value = fresh_trip
    seen_trip: dict[str, Any] = {}

    def _fake_plan(trip: dict[str, Any], risk: dict[str, Any], fog: dict[str, Any], audit_writer: Any = None) -> dict[str, Any]:
        seen_trip.update(trip)
        return {"english_brief": "e", "hindi_brief": "h", "plan_source": "deterministic_fallback_bedrock_unavailable"}

    monkeypatch.setattr(sfn_tasks_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(sfn_tasks_handler, "build_rescue_plan", _fake_plan)
    monkeypatch.setattr(
        sfn_tasks_handler,
        "synthesize_and_upload_voice_briefs",
        lambda **k: {"audio_s3_key_en": None, "audio_s3_key_hi": None, "voice_status": "local_no_s3_bucket"},
    )
    monkeypatch.setattr(sfn_tasks_handler, "_emit_metric", lambda *a, **k: None)

    sfn_tasks_handler.generate_rescue_plan_and_voice(
        {
            "tripId": "t1",
            "rescueId": "r1",
            "trip": {"trip_id": "t1", "mobility": "standard"},
            "risk": {"state": "RED"},
            "fog": {"visibility_m": 48},
        },
        None,
    )
    assert seen_trip["mobility"] == "wheelchair"


def test_monitor_handler_persists_weather_and_emits_metric(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    fake_store.list_active_trips.return_value = [
        {"trip_id": "t-live", "hub_code": "NDLS", "trip_active": True},
        {"trip_id": "t-dead", "hub_code": "NDLS", "trip_active": False},
    ]
    fake_cw = MagicMock()
    monkeypatch.setattr(monitor_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(monitor_handler, "_get_cw_client", lambda region: fake_cw)
    monkeypatch.setattr(
        monitor_handler,
        "fetch_corridor_weather",
        lambda lat, lon, timeout=4.0: {
            "ok": True,
            "visibility_m": 220.0,
            "observed_hour_ist": "2026-12-20T06:00",
            "source_badge": "LIVE_WEATHER",
        },
    )
    out = monitor_handler.handler({}, None)
    assert out == {"ok": True, "checked_active_trips": 1, "live_weather_ok": 1, "deactivated_cleaned": 1}
    fake_cw.put_metric_data.assert_called_once()
    metric = fake_cw.put_metric_data.call_args.kwargs["MetricData"][0]
    assert metric["MetricName"] == "CorridorVisibilityM"
    assert metric["Value"] == 220.0


# ---------------------------------------------------------------------------
# 5. api_handler.py
# ---------------------------------------------------------------------------


def _api_event(method: str, path: str, body: dict[str, Any] | str | None = None, trip_id: str | None = None) -> dict[str, Any]:
    evt: dict[str, Any] = {
        "requestContext": {"http": {"method": method}},
        "rawPath": path,
        "pathParameters": {"tripId": trip_id} if trip_id else {},
    }
    if body is not None:
        evt["body"] = body if isinstance(body, str) else json.dumps(body)
    return evt


def test_api_health_and_opaque_500(monkeypatch: pytest.MonkeyPatch) -> None:
    resp = api_handler.handler(_api_event("GET", "/health"), None)
    assert resp["statusCode"] == 200
    body = json.loads(resp["body"])
    assert body["ok"] is True
    assert body["mode"] == "aws"
    assert body["cedar"] != ""

    bad_store = MagicMock()
    bad_store.get_trip_bundle.side_effect = RuntimeError("SECRET_TABLE_ARN=arn:aws:dynamodb:secret")
    monkeypatch.setattr(api_handler, "DynamoStore", lambda: bad_store)
    err_resp = api_handler.handler(_api_event("GET", "/trips/t-1", trip_id="t-1"), None)
    assert err_resp["statusCode"] == 500
    err_body = json.loads(err_resp["body"])
    assert err_body["error"] == "INTERNAL_ERROR"
    assert "SECRET_TABLE_ARN" not in err_resp["body"]
    assert "request_id" in err_body


def test_api_step_releases_lock_on_sfn_failure_and_sets_simulated_badge(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    fake_store.get_trip.return_value = {
        "trip_id": "t-1",
        "corridor_id": "BPL-NDLS-DDN",
        "hub_code": "NDLS",
        "destination": "DDN",
        "layover_min": 85,
        "station_base_transfer_min": 18,
        "station_transfer_std_min": 6,
        "mobility_multiplier": 1.5,
        "risk_state": "AMBER",
        "replay_cursor": 2,
        "trip_active": True,
    }
    fake_store.put_ping.side_effect = lambda tid, p: p
    fake_store.acquire_rescue_lock.return_value = True

    fake_sfn = MagicMock()
    fake_sfn.start_execution.side_effect = RuntimeError("SFN down")

    monkeypatch.setattr(api_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(api_handler, "STATE_MACHINE_ARN", "arn:aws:states:ap-south-1:123:stateMachine:Test")
    monkeypatch.setattr(api_handler, "_get_sfn_client", lambda region: fake_sfn)
    monkeypatch.setattr(api_handler, "publish_trip_event", lambda *a, **k: {"published": False})

    # Step 3 triggers RED -> SFN failure -> lock must be released & error opaque 500
    resp = api_handler.handler(
        _api_event("POST", "/trips/t-1/step", {"checkpoint_step": 3}, trip_id="t-1"),
        None,
    )
    assert resp["statusCode"] == 500
    fake_store.release_rescue_lock.assert_called_once_with("t-1")

    # Test overrides_used includes remaining_distance_km, minutes_to_leg2_cutoff, fogpass_active
    monkeypatch.setattr(api_handler, "STATE_MACHINE_ARN", "")
    fake_store.get_trip.return_value["risk_state"] = "GREEN"
    for field, val in [
        ("remaining_distance_km", 250),
        ("minutes_to_leg2_cutoff", 200),
        ("fogpass_active", False),
    ]:
        r = api_handler.handler(
            _api_event("POST", "/trips/t-1/step", {"checkpoint_step": 1, field: val}, trip_id="t-1"),
            None,
        )
        assert r["statusCode"] == 200
        payload = json.loads(r["body"])
        assert payload["ping"]["data_source_badge"] == "SIMULATED_PING"
        assert "alert_expiry" in payload
        assert "tdr_advisory" in payload


def test_api_acknowledge_guards_409_and_ack_note(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    fake_store.get_trip.return_value = {"trip_id": "t-1", "active_rescue_id": "r-1", "trip_active": True}
    fake_sfn = MagicMock()
    monkeypatch.setattr(api_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(api_handler, "_get_sfn_client", lambda region: fake_sfn)
    monkeypatch.setattr(api_handler, "publish_trip_event", lambda *a, **k: {"published": False})

    # Invalid actor -> 400
    bad_actor = api_handler.handler(
        _api_event("POST", "/trips/t-1/acknowledge", {"actor": "stranger"}, trip_id="t-1"),
        None,
    )
    assert bad_actor["statusCode"] == 400

    # PLANNING / no task token -> 409
    fake_store.get_rescue.return_value = {"rescue_id": "r-1", "status": "PLANNING"}
    planning = api_handler.handler(
        _api_event("POST", "/trips/t-1/acknowledge", {"actor": "passenger"}, trip_id="t-1"),
        None,
    )
    assert planning["statusCode"] == 409

    # Already ACKED -> 409
    fake_store.get_rescue.return_value = {"rescue_id": "r-1", "status": "ACKED"}
    acked = api_handler.handler(
        _api_event("POST", "/trips/t-1/acknowledge", {"actor": "passenger"}, trip_id="t-1"),
        None,
    )
    assert acked["statusCode"] == 409

    # TaskTimedOut ClientError -> 409
    fake_store.get_rescue.return_value = {"rescue_id": "r-1", "status": "OPEN", "task_token": "tok-old"}
    fake_sfn.send_task_success.side_effect = _make_fake_client_error("TaskTimedOut")
    timed_out = api_handler.handler(
        _api_event("POST", "/trips/t-1/acknowledge", {"actor": "family"}, trip_id="t-1"),
        None,
    )
    assert timed_out["statusCode"] == 409

    # Early family ack while OPEN with family_auto_notify=False -> 409 FAMILY_ACK_BEFORE_ESCALATION
    fake_sfn.send_task_success.side_effect = None
    fake_store.get_rescue.return_value = {"rescue_id": "r-1", "status": "OPEN", "task_token": "tok-open"}
    early_fam = api_handler.handler(
        _api_event("POST", "/trips/t-1/acknowledge", {"actor": "family", "ack_note": "Too early"}, trip_id="t-1"),
        None,
    )
    assert early_fam["statusCode"] == 409
    assert json.loads(early_fam["body"])["error"] == "FAMILY_ACK_BEFORE_ESCALATION"

    # FAILSAFE rescue returns explicit 409 RESCUE_FAILSAFE
    fake_store.get_rescue.return_value = {"rescue_id": "r-1", "status": "FAILSAFE"}
    fs = api_handler.handler(
        _api_event("POST", "/trips/t-1/acknowledge", {"actor": "passenger"}, trip_id="t-1"),
        None,
    )
    assert fs["statusCode"] == 409
    assert json.loads(fs["body"])["error"] == "RESCUE_FAILSAFE"

    # Valid family ack when ESCALATED with ack_note -> 200, clear_task_token=True, conditional status guard
    fake_store.get_rescue.return_value = {"rescue_id": "r-1", "status": "ESCALATED", "task_token": "tok-esc"}
    ok = api_handler.handler(
        _api_event(
            "POST",
            "/trips/t-1/acknowledge",
            {"actor": "family", "ack_note": "Meeting at Ajmeri Gate"},
            trip_id="t-1",
        ),
        None,
    )
    assert ok["statusCode"] == 200
    body = json.loads(ok["body"])
    assert body["ack_note"] == "Meeting at Ajmeri Gate"
    assert body["status"] == "ACKED"
    upd_kwargs = fake_store.update_rescue.call_args.kwargs
    assert upd_kwargs["clear_task_token"] is True
    assert upd_kwargs["allowed_statuses"] == ("OPEN", "ESCALATED")
    assert fake_store.update_rescue.call_args.args[2]["ack_note"] == "Meeting at Ajmeri Gate"


def test_api_new_winning_routes(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    trip = {
        "trip_id": "t-win",
        "corridor_id": "CNB-NDLS-UMB",
        "hub_code": "NDLS",
        "destination": "UMB",
        "layover_min": 75,
        "station_base_transfer_min": 18,
        "station_transfer_std_min": 6,
        "mobility_multiplier": 1.5,
        "risk_state": "RED",
        "trip_active": True,
    }
    fake_store.get_trip.return_value = trip
    fake_store.get_trip_bundle.return_value = {"trip": trip, "pings": [], "rescues": [], "audits": []}
    fake_store.put_audit.side_effect = lambda tid, rec: rec
    monkeypatch.setattr(api_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(api_handler, "publish_trip_event", lambda *a, **k: {"published": False})
    monkeypatch.setattr(api_handler, "_emit_cloudwatch_metric", lambda *a, **k: None)

    sw = api_handler.handler(
        _api_event("POST", "/trips/t-win/sweep", {"fogpass_active": False, "linked_pnr": True}, trip_id="t-win"),
        None,
    )
    assert sw["statusCode"] == 200
    sw_body = json.loads(sw["body"])
    assert len(sw_body["matrix"]["mobilities"]) == 4
    assert sw_body["fogpass_active"] is False
    assert "tdr_advisory" in sw_body

    pm = api_handler.handler(_api_event("GET", "/trips/t-win/policy-matrix", trip_id="t-win"), None)
    assert pm["statusCode"] == 200
    pm_body = json.loads(pm["body"])
    assert pm_body["matrix"]["summary"]["fail_closed_verified"] is True
    assert pm_body["fail_closed_probe"]["reason"] == "FAIL_CLOSED_POLICY_ERROR"

    inj = api_handler.handler(
        _api_event("POST", "/trips/t-win/policy-probe", {"action": "prompt_injection_override"}, trip_id="t-win"),
        None,
    )
    assert inj["statusCode"] == 200
    inj_body = json.loads(inj["body"])
    assert inj_body["decision"]["decision"] == "DENY"
    assert inj_body["audit"]["probe"] is True

    corrupt = api_handler.handler(
        _api_event("POST", "/trips/t-win/policy-probe", {"action": "simulate_corrupt_policy"}, trip_id="t-win"),
        None,
    )
    assert corrupt["statusCode"] == 200
    corrupt_body = json.loads(corrupt["body"])
    assert corrupt_body["decision"]["reason"] == "FAIL_CLOSED_POLICY_ERROR"
    assert corrupt_body["audit"]["probe"] is True


# ---------------------------------------------------------------------------
# 6. local_server.py end-to-end HTTP parity tests
# ---------------------------------------------------------------------------


@pytest.fixture()
def local_url() -> Any:
    local_server.reset_state()
    srv = local_server.create_server("127.0.0.1", 0)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{port}"
    srv.shutdown()
    srv.server_close()


def test_local_server_parity_and_error_handling(local_url: str) -> None:
    # /health returns real cedarpy version
    hr = requests.get(f"{local_url}/health", timeout=5)
    assert hr.status_code == 200
    assert hr.json()["ok"] is True
    assert hr.json()["cedar"] != "unknown"

    # Bad JSON / wrong type -> clean 400 JSON (no TCP drop!)
    bad_json = requests.post(
        f"{local_url}/demo/replay-dec17",
        data="{not-json",
        headers={"Content-Type": "application/json"},
        timeout=5,
    )
    assert bad_json.status_code == 400
    assert bad_json.json()["error"] == "INVALID_INPUT"

    bad_type = requests.post(
        f"{local_url}/demo/replay-dec17",
        data="[1,2,3]",
        headers={"Content-Type": "application/json"},
        timeout=5,
    )
    assert bad_type.status_code == 400

    # Oversized Content-Length -> 413
    too_big = requests.post(
        f"{local_url}/trips",
        data="x" * (local_server.MAX_BODY_BYTES + 10),
        headers={"Content-Type": "application/json"},
        timeout=5,
    )
    assert too_big.status_code == 413

    # CNB-NDLS-UMB corridor replay + golden flow
    cr = requests.post(f"{local_url}/demo/replay-dec17", json={"corridor_id": "CNB-NDLS-UMB"}, timeout=5)
    assert cr.status_code == 201
    cnb_id = cr.json()["tripId"]
    assert cr.json()["corridor_id"] == "CNB-NDLS-UMB"

    # Default Dec 17 replay through RED -> ack -> double-ack 409
    r = requests.post(f"{local_url}/demo/replay-dec17", json={}, timeout=5)
    assert r.status_code == 201
    tid = r.json()["tripId"]
    for step_idx in (1, 2, 3):
        sr = requests.post(
            f"{local_url}/trips/{tid}/step",
            json={"checkpoint_step": step_idx, "fogpass_active": step_idx != 2},
            timeout=5,
        )
        assert sr.status_code == 200
        assert "alert_expiry" in sr.json()
        assert "tdr_advisory" in sr.json()

    gr = requests.get(f"{local_url}/trips/{tid}", timeout=5)
    assert gr.status_code == 200
    latest = gr.json()["latest_rescue"]
    assert latest["status"] == "OPEN"
    assert latest["audio_url_en"] is None
    assert latest["audio_url_hi"] is None
    assert latest["ack_timeout_sec"] == 90

    # Sweep + Policy Matrix + New probes
    sw = requests.post(f"{local_url}/trips/{tid}/sweep", json={"fogpass_active": False}, timeout=5)
    assert sw.status_code == 200
    assert len(sw.json()["matrix"]["cells"]) == 4

    pm = requests.get(f"{local_url}/trips/{cnb_id}/policy-matrix", timeout=5)
    assert pm.status_code == 200
    assert pm.json()["matrix"]["summary"]["fail_closed_verified"] is True

    inj = requests.post(f"{local_url}/trips/{tid}/policy-probe", json={"action": "prompt_injection_override"}, timeout=5)
    assert inj.status_code == 200
    assert inj.json()["decision"]["decision"] == "DENY"

    cor = requests.post(f"{local_url}/trips/{tid}/policy-probe", json={"action": "simulate_corrupt_policy"}, timeout=5)
    assert cor.status_code == 200
    assert cor.json()["decision"]["reason"] == "FAIL_CLOSED_POLICY_ERROR"

    # Acknowledge with note -> ACKED; double-ack -> 409
    ar = requests.post(
        f"{local_url}/trips/{tid}/acknowledge",
        json={"actor": "family", "ack_note": "Booking Backup Cab"},
        timeout=5,
    )
    assert ar.status_code == 200
    assert ar.json()["status"] == "ACKED"
    assert ar.json()["ack_note"] == "Booking Backup Cab"

    ar2 = requests.post(
        f"{local_url}/trips/{tid}/acknowledge",
        json={"actor": "family"},
        timeout=5,
    )
    assert ar2.status_code == 409


def test_store_rejects_non_finite_float_and_handles_non_finite_decimal() -> None:
    from decimal import Decimal

    with pytest.raises(ValueError, match="Non-finite float"):
        store_mod._to_dynamo({"bad": float("nan")})
    with pytest.raises(ValueError, match="Non-finite float"):
        store_mod._to_dynamo(float("inf"))
    assert store_mod._to_dynamo(True) is True
    assert store_mod._to_dynamo(12.5) == Decimal("12.5")
    assert store_mod._from_dynamo(Decimal("NaN")) != store_mod._from_dynamo(Decimal("NaN"))
    assert store_mod._from_dynamo(Decimal("10.0")) == 10
    assert store_mod._from_dynamo(Decimal("10.5")) == 10.5


def test_sfn_close_rescue_handles_naive_and_acked_at(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    fake_store.get_rescue.return_value = {
        "opened_at": "2026-12-20T10:00:00",
        "acked_at": "2026-12-20T10:00:42",
    }
    emitted: list[tuple[str, float, str]] = []
    monkeypatch.setattr(sfn_tasks_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(sfn_tasks_handler, "publish_trip_event", lambda *a, **k: {"published": False})
    monkeypatch.setattr(
        sfn_tasks_handler,
        "_emit_metric",
        lambda name, value, unit="Count", dimensions=None: emitted.append((name, value, unit)),
    )
    out = sfn_tasks_handler.close_rescue_incident({"tripId": "t1", "rescueId": "r1"}, None)
    assert out == {"closed": True, "rescueId": "r1", "status": "CLOSED"}
    assert ("TimeToAcknowledgeSec", 42.0, "Seconds") in emitted
    fake_store.release_rescue_lock.assert_called_once_with("t1")


def test_security_and_parity_regressions(monkeypatch: pytest.MonkeyPatch) -> None:
    from kohrarelay import policy_guard, rescue_agent

    # 1. Fail-closed missing trip_active + case-insensitive risk_state normalization
    den_missing = policy_guard.check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"notify_passenger"',
        {"trip_id": "t-miss"},
        {"risk_state": "RED"},
    )
    assert den_missing["allowed"] is False

    den_lower_green = policy_guard.check_cedar_allowed(
        'Agent::"kohrarelay-planner"',
        'Action::"share_pnr_details"',
        {"trip_id": "t-priv", "trip_active": True, "privacy_quiet_mode": True},
        {"risk_state": "green"},
    )
    assert den_lower_green["allowed"] is False
    assert "forbid-pnr-share-in-green-quiet-mode" in den_lower_green["policy_ids"]

    # 2. Policy ID mapper ignores "permit(fake)" inside string literals
    sample_pol = '@id("p0")\npermit(principal, action, resource) when { context.note == "permit(fake)" };\n@id("p1")\nforbid(principal, action, resource);'
    assert policy_guard._build_policy_id_map(sample_pol) == {"policy0": "p0", "policy1": "p1"}

    # 3. _enrich_rescue & _sanitize_trip_for_public strip internal tokens/ARNs/email
    monkeypatch.setattr(api_handler, "mint_presigned_audio_url", lambda k: f"https://s3/{k}" if k else None)
    enriched = api_handler._enrich_rescue(
        {
            "rescue_id": "rsc-1",
            "status": "OPEN",
            "task_token": "SECRET_TOKEN",
            "sfn_execution_arn": "arn:aws:states:ap-south-1:123456789012:execution:x",
            "audio_s3_key_en": "audio/t/r_en.mp3",
            "audio_s3_key_hi": None,
            "ttl": 999999,
        }
    )
    for leaked in ("task_token", "sfn_execution_arn", "audio_s3_key_en", "audio_s3_key_hi", "ttl"):
        assert leaked not in enriched
    san = api_handler._sanitize_trip_for_public({"trip_id": "t1", "family_email": "mom@example.com", "PK": "TRIP#t1"})
    assert "family_email" not in san and "PK" not in san and san["has_family_email"] is True

    # 4. close_rescue_incident preserves CEDAR_DENIED / FAILSAFE terminal statuses
    fake_store = MagicMock()
    fake_store.get_rescue.return_value = {"status": "CEDAR_DENIED"}
    monkeypatch.setattr(sfn_tasks_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(sfn_tasks_handler, "publish_trip_event", lambda *a, **k: {"published": False})
    res_den = sfn_tasks_handler.close_rescue_incident({"tripId": "t1", "rescueId": "r1"}, None)
    assert res_den["status"] == "CEDAR_DENIED"
    assert "status" not in fake_store.update_rescue.call_args.args[2]

    # 5. verify_plan_numbers rejects bad fare string without raising, suffix currency, URLs & allows observed_hour_ist
    opts = rescue_agent.filter_alternates("NDLS", "DDN", "elderly", limit=2)
    risk = {"p_miss": 0.9374, "expected_margin_min": -37.1, "margin_std_min": 24.1, "state": "RED"}
    fog = {"observed_hour_ist": "2026-12-20T22:50"}
    bad_plan = {
        "recommended_action": "See https://evil.example and pay 9999 rupees as of 22:50",
        "english_brief": "Take backup",
        "hindi_brief": "वैकल्पिक सेवा",
        "family_pickup_note": "Wait",
        "ranked_options": [{"id": opts[0]["id"], "fare_inr_est": "TBD", "depart_hhmm": opts[0]["depart_hhmm"]}],
    }
    check = rescue_agent.verify_plan_numbers(bad_plan, opts, risk, fog)
    assert check["numbers_verified"] is False
    assert any(t.startswith("url:") for t in check["unverified_tokens"])
    assert any(t == "fare:₹9999" for t in check["unverified_tokens"])
    assert not any("22:50" in t for t in check["unverified_tokens"])

    # 6. events_publisher flags AppSync partial `failed` array as unpublished
    class _FailResp:
        status = 200
        def read(self) -> bytes:
            return b'{"successful": [], "failed": [{"index": 0, "errorCode": "Bad"}]}'
        def __enter__(self) -> "_FailResp":
            return self
        def __exit__(self, *args: Any) -> bool:
            return False

    monkeypatch.setattr(events_publisher, "APPSYNC_HTTP_DOMAIN", "ex.appsync-api.ap-south-1.amazonaws.com")
    monkeypatch.setattr(events_publisher, "APPSYNC_API_KEY", "test-key")
    monkeypatch.setattr(events_publisher, "APPSYNC_AUTH_MODE", "")
    monkeypatch.setattr(events_publisher.urllib.request, "urlopen", lambda req, timeout=0: _FailResp())
    pub = events_publisher.publish_trip_event("t1", {"ok": True})
    assert pub["published"] is False and pub["reason"] == "appsync_partial_failure"

    # 7. _enrich_plan canonicalizes ranked_options metadata so LLM cannot inject phishing text
    tampered = {
        "recommended_action": "Hold",
        "english_brief": "e",
        "hindi_brief": "h",
        "family_pickup_note": "f",
        "ranked_options": [{"id": opts[0]["id"], "service_name": "PHISHING BUS", "boarding_point": "FAKE"}],
    }
    enriched_plan = rescue_agent._enrich_plan(tampered, {"hub_code": "NDLS", "destination": "DDN", "mobility": "elderly"}, risk, fog, opts)
    assert enriched_plan["ranked_options"][0]["service_name"] == opts[0]["service_name"]
    assert enriched_plan["ranked_options"][0]["boarding_point"] == opts[0]["boarding_point"]

    # 8. api_handler /sweep recomputes TDR p_miss for swept high delay & uses corridor_fog_severity directly
    sw_store = MagicMock()
    sw_trip = {
        "trip_id": "t-sw",
        "corridor_id": "BPL-NDLS-DDN",
        "hub_code": "NDLS",
        "destination": "DDN",
        "layover_min": 85,
        "station_base_transfer_min": 18,
        "station_transfer_std_min": 6,
        "mobility_multiplier": 1.35,
        "risk_state": "GREEN",
        "trip_active": True,
    }
    sw_store.get_trip.return_value = sw_trip
    sw_store.get_trip_bundle.return_value = {"trip": sw_trip, "pings": [{"fog": {"severity": 0.2232}, "risk": {"p_miss": 0.0016}, "reported_delay_min": 12.0, "telemetry_age_min": 5.0, "remaining_distance_km": 310.0, "minutes_to_leg2_cutoff": 250.0, "fogpass_active": True}]}
    monkeypatch.setattr(api_handler, "DynamoStore", lambda: sw_store)
    sw_resp = api_handler.handler(
        _api_event("POST", "/trips/t-sw/sweep", {"corridor_fog_severity": 0.2232, "reported_delay_min": 120.0, "linked_pnr": True}, trip_id="t-sw"),
        None,
    )
    sw_data = json.loads(sw_resp["body"])
    assert sw_data["base_inputs"]["corridor_fog_severity"] == 0.2232
    assert sw_data["tdr_advisory"]["eligible_status"] == "LIKELY_ELIGIBLE_LINKED_PNR"


def test_api_stage_prefix_and_sfn_reported_delay_and_cedar_denied_409(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_store = MagicMock()
    trip = {
        "trip_id": "t-stg",
        "corridor_id": "BPL-NDLS-DDN",
        "hub_code": "NDLS",
        "destination": "DDN",
        "layover_min": 85,
        "station_base_transfer_min": 18,
        "station_transfer_std_min": 6,
        "mobility_multiplier": 1.5,
        "risk_state": "AMBER",
        "replay_cursor": 2,
        "trip_active": True,
        "active_rescue_id": "r-den",
    }
    fake_store.get_trip.return_value = trip
    fake_store.get_rescue.return_value = {"rescue_id": "r-den", "status": "CEDAR_DENIED"}
    fake_store.put_ping.side_effect = lambda tid, p: p
    fake_store.acquire_rescue_lock.return_value = True

    fake_sfn = MagicMock()
    fake_sfn.start_execution.return_value = {"executionArn": "arn:aws:states:ap-south-1:123:execution:x"}

    monkeypatch.setattr(api_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(api_handler, "STATE_MACHINE_ARN", "arn:aws:states:ap-south-1:123:stateMachine:Test")
    monkeypatch.setattr(api_handler, "_get_sfn_client", lambda region: fake_sfn)
    monkeypatch.setattr(api_handler, "publish_trip_event", lambda *a, **k: {"published": False})

    # Named stage prefix /prod/health should route cleanly to /health
    h_evt = {
        "requestContext": {"http": {"method": "GET"}, "stage": "prod"},
        "rawPath": "/prod/health",
        "pathParameters": {},
    }
    hr = api_handler.handler(h_evt, None)
    assert hr["statusCode"] == 200

    # SFN launch must include reported_delay_min in risk payload
    sr = api_handler.handler(
        _api_event("POST", "/trips/t-stg/step", {"checkpoint_step": 3}, trip_id="t-stg"),
        None,
    )
    assert sr["statusCode"] == 200
    sfn_input = json.loads(fake_sfn.start_execution.call_args.kwargs["input"])
    assert sfn_input["risk"]["reported_delay_min"] == 58.0

    # Acknowledge on CEDAR_DENIED rescue returns explicit 409 RESCUE_CEDAR_DENIED
    ar = api_handler.handler(
        _api_event("POST", "/trips/t-stg/acknowledge", {"actor": "passenger"}, trip_id="t-stg"),
        None,
    )
    assert ar["statusCode"] == 409
    assert json.loads(ar["body"])["error"] == "RESCUE_CEDAR_DENIED"


def test_local_server_custom_dest_no_crash_plan_enrichment_and_timeout_escalation(local_url: str) -> None:
    import time

    # Custom trip with unsupported destination LKO must NOT crash on Step 3 RED
    cr = requests.post(
        f"{local_url}/trips",
        json={
            "leg1": "Custom Leg 1",
            "leg2": "Custom Leg 2",
            "hub_code": "NDLS",
            "destination": "LKO",
            "layover_min": 85,
            "mobility": "elderly",
        },
        timeout=5,
    )
    assert cr.status_code == 201
    custom_id = cr.json()["tripId"]

    sr = requests.post(
        f"{local_url}/trips/{custom_id}/step",
        json={"checkpoint_step": 3, "ack_timeout_sec": 1.0},
        timeout=5,
    )
    assert sr.status_code == 200
    assert sr.json()["rescue_launched"] is True

    gr = requests.get(f"{local_url}/trips/{custom_id}", timeout=5)
    assert gr.status_code == 200
    plan = gr.json()["latest_rescue"]["plan_json"]
    assert plan["ranked_options"] == []
    assert "sms_digest" in plan and len(plan["sms_digest"]) <= 160
    assert "whatsapp_share_text" in plan
    assert "verified_facts_label" in plan

    # Wait briefly for 1s timeout escalation to fire and verify Cedar ALLOW -> ESCALATED
    time.sleep(1.3)
    gr2 = requests.get(f"{local_url}/trips/{custom_id}", timeout=5)
    assert gr2.status_code == 200
    assert gr2.json()["latest_rescue"]["status"] == "ESCALATED"
    assert any(a["action"] == 'Action::"escalate_family_relay"' and a["decision"] == "ALLOW" for a in gr2.json()["audits"])

    # Invalid inputs and 404s
    assert requests.get(f"{local_url}/trips/does-not-exist", timeout=5).status_code == 404
    assert requests.get(f"{local_url}/trips/bad!id", timeout=5).status_code == 400
    assert (
        requests.post(
            f"{local_url}/trips/{custom_id}/step",
            json={"checkpoint_step": 99},
            timeout=5,
        ).status_code
        == 400
    )

    # reset_state cancels active timers cleanly
    local_server.reset_state()
    assert len(local_server._TIMERS) == 0


def test_sfn_failsafe_broadcast_persists_status_and_audit_and_survives_ddb_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_store = MagicMock()
    fake_sns = MagicMock()
    fake_evt = MagicMock()
    emitted: list[str] = []

    monkeypatch.setattr(sfn_tasks_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(sfn_tasks_handler, "_publish_sns", fake_sns)
    monkeypatch.setattr(sfn_tasks_handler, "publish_trip_event", fake_evt)
    monkeypatch.setattr(
        sfn_tasks_handler,
        "_emit_metric",
        lambda name, value, unit="Count", dimensions=None: emitted.append(name),
    )

    out = sfn_tasks_handler.failsafe_broadcast_all(
        {
            "tripId": "t-fs",
            "rescueId": "r-fs",
            "notifyError": {"Error": "Lambda.ServiceException"},
        },
        None,
    )
    assert out["failsafe_sent"] is True
    assert out["status"] == "FAILSAFE"
    assert out["audit_persisted"] is True
    assert out["failsafe_reason"] == "notifyError:Lambda.ServiceException"
    upd_args = fake_store.update_rescue.call_args.args
    assert upd_args[0] == "t-fs"
    assert upd_args[1] == "r-fs"
    assert upd_args[2]["status"] == "FAILSAFE"
    assert fake_store.update_rescue.call_args.kwargs["clear_task_token"] is True
    audit_row = fake_store.put_audit.call_args.args[1]
    assert audit_row["decision"] == "FAILSAFE"
    assert audit_row["action"] == 'Action::"failsafe_broadcast_all"'
    assert "FailsafeTriggered" in emitted
    fake_sns.assert_called_once()
    fake_evt.assert_called_once()
    assert fake_evt.call_args.args[1]["status"] == "FAILSAFE"

    # Even if DynamoDB fails completely, emergency SNS + AppSync broadcasts must still fire.
    broken_store = MagicMock()
    broken_store.update_rescue.side_effect = RuntimeError("DDB throttled")
    fake_sns.reset_mock()
    fake_evt.reset_mock()
    monkeypatch.setattr(sfn_tasks_handler, "DynamoStore", lambda: broken_store)

    out_ddb_down = sfn_tasks_handler.failsafe_broadcast_all(
        {"tripId": "t-fs2", "rescueId": "r-fs2"},
        None,
    )
    assert out_ddb_down["failsafe_sent"] is True
    assert out_ddb_down["audit_persisted"] is False
    fake_sns.assert_called_once()
    fake_evt.assert_called_once()


def test_api_contract_endpoint_updates_trip_and_flips_cedar_preview(monkeypatch: pytest.MonkeyPatch) -> None:
    trip_state: dict[str, Any] = {
        "trip_id": "t-ctr",
        "trip_active": True,
        "privacy_quiet_mode": True,
        "family_auto_notify": False,
        "risk_state": "GREEN",
    }
    fake_store = MagicMock()
    fake_store.get_trip.side_effect = lambda tid: dict(trip_state) if tid == "t-ctr" else None

    def _upd_contract(tid: str, privacy_quiet_mode: bool, family_auto_notify: bool, watch_until_ist: str | None = None, contract_note: str | None = None) -> dict[str, Any]:
        trip_state.update(
            {
                "privacy_quiet_mode": privacy_quiet_mode,
                "family_auto_notify": family_auto_notify,
                "watch_until_ist": watch_until_ist,
                "contract_note": contract_note,
                "contract_active": True,
            }
        )
        return dict(trip_state)

    fake_store.update_trip_contract.side_effect = _upd_contract
    monkeypatch.setattr(api_handler, "DynamoStore", lambda: fake_store)
    monkeypatch.setattr(api_handler, "publish_trip_event", lambda *a, **k: {"published": False})

    resp = api_handler.handler(
        _api_event(
            "POST",
            "/trips/t-ctr/contract",
            {
                "privacy_quiet_mode": False,
                "family_auto_notify": True,
                "watch_until_ist": "04:00 IST",
                "contract_note": "Auto-alert family if RED",
            },
            trip_id="t-ctr",
        ),
        None,
    )
    assert resp["statusCode"] == 200
    body = json.loads(resp["body"])
    assert body["contract_active"] is True
    assert body["watch_until_ist"] == "04:00 IST"
    assert body["policy_preview"]["share_pnr_in_green"] == "ALLOW"
    assert body["policy_preview"]["escalate_family_in_red_before_timeout"] == "ALLOW"

    # Re-enable quiet mode + disable auto-notify -> immediate Cedar DENY flip
    resp2 = api_handler.handler(
        _api_event(
            "POST",
            "/trips/t-ctr/contract",
            {"privacy_quiet_mode": True, "family_auto_notify": False},
            trip_id="t-ctr",
        ),
        None,
    )
    assert resp2["statusCode"] == 200
    body2 = json.loads(resp2["body"])
    assert body2["policy_preview"]["share_pnr_in_green"] == "DENY"
    assert body2["policy_preview"]["escalate_family_in_red_before_timeout"] == "DENY"


def test_local_server_contract_and_trace_strip(local_url: str) -> None:
    r = requests.post(f"{local_url}/demo/replay-dec17", json={}, timeout=5)
    assert r.status_code == 201
    tid = r.json()["tripId"]

    cr = requests.post(
        f"{local_url}/trips/{tid}/contract",
        json={"privacy_quiet_mode": False, "family_auto_notify": True, "watch_until_ist": "05:30 IST"},
        timeout=5,
    )
    assert cr.status_code == 200
    cb = cr.json()
    assert cb["watch_until_ist"] == "05:30 IST"
    assert cb["policy_preview"]["share_pnr_in_green"] == "ALLOW"
    assert cb["policy_preview"]["escalate_family_in_red_before_timeout"] == "ALLOW"

    # Trigger RED rescue and verify trace pill strip attached to plan_json
    for s in (1, 2, 3):
        sr = requests.post(f"{local_url}/trips/{tid}/step", json={"checkpoint_step": s}, timeout=5)
        assert sr.status_code == 200
    gr = requests.get(f"{local_url}/trips/{tid}", timeout=5)
    trace = gr.json()["latest_rescue"]["plan_json"]["trace"]
    steps = [t["step"] for t in trace]
    assert steps == ["Risk Engine", "Cedar Guard", "Tool: alternates", "Verifier", "Model/Fallback", "Polly"]
