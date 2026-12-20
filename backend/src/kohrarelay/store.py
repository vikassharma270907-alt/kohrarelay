"""DynamoDB single-table repository (KohraRelayTable) with conditional rescue lock & 7-day TTL."""

from __future__ import annotations

import math
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

TABLE_NAME = os.getenv("TABLE_NAME", "KohraRelayTable")
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
TTL_DAYS = 7

_DDB_TABLES: dict[tuple[str, str], Any] = {}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ttl_epoch(days: int = TTL_DAYS) -> int:
    return int(time.time()) + days * 86400


def _to_dynamo(value: Any) -> Any:
    if isinstance(value, bool):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError(f"Non-finite float cannot be stored in DynamoDB: {value!r}")
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: _to_dynamo(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_to_dynamo(v) for v in value]
    return value


def _from_dynamo(value: Any) -> Any:
    if isinstance(value, Decimal):
        if not value.is_finite():
            return float(value)
        return int(value) if value % 1 == 0 else float(value)
    if isinstance(value, dict):
        return {k: _from_dynamo(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_from_dynamo(v) for v in value]
    return value


def _get_table(table_name: str, region_name: str) -> Any:
    cache_key = (table_name, region_name)
    if cache_key not in _DDB_TABLES:
        import boto3  # type: ignore[import-untyped]

        _DDB_TABLES[cache_key] = boto3.resource("dynamodb", region_name=region_name).Table(table_name)
    return _DDB_TABLES[cache_key]


class DynamoStore:
    """Single-table DynamoDB repository for Trip Meta, Pings, Rescues, and Cedar Audits."""

    def __init__(
        self,
        table_name: str = TABLE_NAME,
        region_name: str = AWS_REGION,
        table: Any | None = None,
    ) -> None:
        self._table = table if table is not None else _get_table(table_name, region_name)

    def put_trip(self, trip: dict[str, Any]) -> dict[str, Any]:
        trip_id = str(trip["trip_id"])
        trip_active = bool(trip.get("trip_active", True))
        next_check = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
        item: dict[str, Any] = {
            **trip,
            "trip_id": trip_id,
            "risk_state": trip.get("risk_state", "GREEN"),
            "trip_active": trip_active,
            "privacy_quiet_mode": bool(trip.get("privacy_quiet_mode", True)),
            "family_auto_notify": bool(trip.get("family_auto_notify", False)),
            "replay_cursor": int(trip.get("replay_cursor", 0)),
            "created_at": trip.get("created_at") or _now_iso(),
            "ttl": _ttl_epoch(),
            # Apply table keys LAST so untrusted trip dicts cannot overwrite PK/SK/GSI keys.
            "PK": f"TRIP#{trip_id}",
            "SK": "META",
        }
        if trip_active:
            item["GSI1PK"] = "STATUS#ACTIVE"
            item["GSI1SK"] = f"{next_check}#{trip_id}"
        else:
            item.pop("GSI1PK", None)
            item.pop("GSI1SK", None)
        item.pop("active_rescue_id", None)
        self._table.put_item(Item=_to_dynamo(item))
        return _from_dynamo(item)

    def get_trip(self, trip_id: str) -> dict[str, Any] | None:
        resp = self._table.get_item(Key={"PK": f"TRIP#{trip_id}", "SK": "META"})
        item = resp.get("Item")
        return _from_dynamo(item) if item else None

    def update_trip_state(
        self,
        trip_id: str,
        risk_state: str | None = None,
        replay_cursor: int | None = None,
        trip_active: bool | None = None,
        extra_updates: dict[str, Any] | None = None,
    ) -> None:
        sets: list[str] = ["#updated_at = :updated_at"]
        removes: list[str] = []
        names: dict[str, str] = {"#updated_at": "updated_at"}
        vals: dict[str, Any] = {":updated_at": _now_iso()}

        if risk_state is not None:
            names["#risk_state"] = "risk_state"
            vals[":risk_state"] = risk_state
            sets.append("#risk_state = :risk_state")
        if replay_cursor is not None:
            names["#replay_cursor"] = "replay_cursor"
            vals[":replay_cursor"] = replay_cursor
            sets.append("#replay_cursor = :replay_cursor")
        if trip_active is not None:
            names["#trip_active"] = "trip_active"
            vals[":trip_active"] = bool(trip_active)
            sets.append("#trip_active = :trip_active")
            if not trip_active:
                names["#gsi1pk"] = "GSI1PK"
                names["#gsi1sk"] = "GSI1SK"
                removes.extend(["#gsi1pk", "#gsi1sk"])
            else:
                next_check = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
                names["#gsi1pk"] = "GSI1PK"
                names["#gsi1sk"] = "GSI1SK"
                vals[":gsi1pk"] = "STATUS#ACTIVE"
                vals[":gsi1sk"] = f"{next_check}#{trip_id}"
                sets.extend(["#gsi1pk = :gsi1pk", "#gsi1sk = :gsi1sk"])
        if extra_updates:
            reserved_keys = {"PK", "SK", "GSI1PK", "GSI1SK", "active_rescue_id"}
            for idx, (k, v) in enumerate(extra_updates.items()):
                if k in reserved_keys:
                    continue
                nk = f"#ex{idx}"
                vk = f":ex{idx}"
                names[nk] = k
                vals[vk] = _to_dynamo(v)
                sets.append(f"{nk} = {vk}")

        expr_parts = []
        if sets:
            expr_parts.append("SET " + ", ".join(sets))
        if removes:
            expr_parts.append("REMOVE " + ", ".join(removes))

        self._table.update_item(
            Key={"PK": f"TRIP#{trip_id}", "SK": "META"},
            UpdateExpression=" ".join(expr_parts),
            ConditionExpression="attribute_exists(PK)",
            ExpressionAttributeNames=names,
            ExpressionAttributeValues=vals,
        )

    def update_trip_contract(
        self,
        trip_id: str,
        privacy_quiet_mode: bool,
        family_auto_notify: bool,
        watch_until_ist: str | None = None,
        contract_note: str | None = None,
    ) -> dict[str, Any]:
        """Persist a bounded Fog-Watch Sleep Contract driving live Cedar entity attributes."""
        extra: dict[str, Any] = {
            "privacy_quiet_mode": bool(privacy_quiet_mode),
            "family_auto_notify": bool(family_auto_notify),
            "contract_active": True,
        }
        if watch_until_ist is not None:
            extra["watch_until_ist"] = str(watch_until_ist).strip()[:32]
        if contract_note is not None:
            extra["contract_note"] = str(contract_note).strip()[:160]
        self.update_trip_state(trip_id, extra_updates=extra)
        updated = self.get_trip(trip_id)
        if updated is not None:
            return updated
        return {"trip_id": trip_id, **extra}

    def acquire_rescue_lock(self, trip_id: str, rescue_id: str) -> bool:
        """Atomic conditional write preventing duplicate concurrent Step Functions executions."""
        from botocore.exceptions import ClientError  # type: ignore[import-untyped]

        try:
            self._table.update_item(
                Key={"PK": f"TRIP#{trip_id}", "SK": "META"},
                UpdateExpression="SET active_rescue_id = :r, risk_state = :s, updated_at = :u",
                ConditionExpression="attribute_exists(PK) AND attribute_not_exists(active_rescue_id)",
                ExpressionAttributeValues={
                    ":r": rescue_id,
                    ":s": "RED",
                    ":u": _now_iso(),
                },
            )
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise

    def release_rescue_lock(self, trip_id: str, deactivate_trip: bool = False) -> None:
        if deactivate_trip:
            self._table.update_item(
                Key={"PK": f"TRIP#{trip_id}", "SK": "META"},
                UpdateExpression="REMOVE active_rescue_id, GSI1PK, GSI1SK SET trip_active = :a, updated_at = :u",
                ExpressionAttributeValues={":a": False, ":u": _now_iso()},
            )
            return
        self._table.update_item(
            Key={"PK": f"TRIP#{trip_id}", "SK": "META"},
            UpdateExpression="REMOVE active_rescue_id SET updated_at = :u",
            ExpressionAttributeValues={":u": _now_iso()},
        )

    def put_ping(self, trip_id: str, ping: dict[str, Any]) -> dict[str, Any]:
        ts = _now_iso()
        short_id = uuid.uuid4().hex[:6]
        item = {
            **ping,
            "timestamp": ping.get("timestamp") or ts,
            "ttl": _ttl_epoch(),
            "PK": f"TRIP#{trip_id}",
            "SK": f"PING#{ts}#{short_id}",
        }
        self._table.put_item(Item=_to_dynamo(item))
        return _from_dynamo(item)

    def put_rescue(self, trip_id: str, rescue_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        item = {
            **payload,
            "trip_id": trip_id,
            "rescue_id": rescue_id,
            "created_at": payload.get("created_at") or _now_iso(),
            "ttl": _ttl_epoch(),
            "PK": f"TRIP#{trip_id}",
            "SK": f"RESCUE#{rescue_id}",
        }
        self._table.put_item(Item=_to_dynamo(item))
        return _from_dynamo(item)

    def update_rescue(
        self,
        trip_id: str,
        rescue_id: str,
        updates: dict[str, Any],
        clear_task_token: bool = False,
        allowed_statuses: tuple[str, ...] | None = None,
    ) -> bool:
        names: dict[str, str] = {}
        vals: dict[str, Any] = {}
        sets: list[str] = []
        removes: list[str] = []
        for idx, (k, v) in enumerate(updates.items()):
            if k in {"PK", "SK"}:
                continue
            if clear_task_token and k == "task_token":
                continue
            nk = f"#k{idx}"
            vk = f":v{idx}"
            names[nk] = k
            vals[vk] = _to_dynamo(v)
            sets.append(f"{nk} = {vk}")
        if clear_task_token:
            names["#tok"] = "task_token"
            removes.append("#tok")
        if not sets and not removes:
            return False
        expr_parts: list[str] = []
        if sets:
            expr_parts.append("SET " + ", ".join(sets))
        if removes:
            expr_parts.append("REMOVE " + ", ".join(removes))
        kwargs: dict[str, Any] = {
            "Key": {"PK": f"TRIP#{trip_id}", "SK": f"RESCUE#{rescue_id}"},
            "UpdateExpression": " ".join(expr_parts),
            "ExpressionAttributeNames": names,
        }
        cond_parts = ["attribute_exists(PK)"]
        if allowed_statuses:
            names["#cond_status"] = "status"
            status_placeholders = []
            for s_idx, st_val in enumerate(allowed_statuses):
                ph = f":cs{s_idx}"
                vals[ph] = st_val
                status_placeholders.append(ph)
            cond_parts.append(f"#cond_status IN ({', '.join(status_placeholders)})")
        kwargs["ConditionExpression"] = " AND ".join(cond_parts)
        if vals:
            kwargs["ExpressionAttributeValues"] = vals
        if not allowed_statuses:
            self._table.update_item(**kwargs)
            return True
        from botocore.exceptions import ClientError  # type: ignore[import-untyped]

        try:
            self._table.update_item(**kwargs)
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise

    def get_rescue(self, trip_id: str, rescue_id: str) -> dict[str, Any] | None:
        resp = self._table.get_item(Key={"PK": f"TRIP#{trip_id}", "SK": f"RESCUE#{rescue_id}"})
        item = resp.get("Item")
        return _from_dynamo(item) if item else None

    def put_audit(self, trip_id: str, record: dict[str, Any]) -> dict[str, Any]:
        ts = _now_iso()
        short_id = uuid.uuid4().hex[:6]
        item = {
            **record,
            "timestamp": ts,
            "ttl": _ttl_epoch(),
            "PK": f"TRIP#{trip_id}",
            "SK": f"AUDIT#{ts}#{short_id}",
        }
        self._table.put_item(Item=_to_dynamo(item))
        return _from_dynamo(item)

    def get_trip_bundle(self, trip_id: str) -> dict[str, Any] | None:
        from boto3.dynamodb.conditions import Key  # type: ignore[import-untyped]

        items: list[dict[str, Any]] = []
        query_kwargs: dict[str, Any] = {
            "KeyConditionExpression": Key("PK").eq(f"TRIP#{trip_id}"),
        }
        while True:
            resp = self._table.query(**query_kwargs)
            items.extend(_from_dynamo(i) for i in resp.get("Items", []))
            last_key = resp.get("LastEvaluatedKey")
            if not last_key:
                break
            query_kwargs["ExclusiveStartKey"] = last_key

        if not items:
            return None

        meta = None
        pings: list[dict[str, Any]] = []
        rescues: list[dict[str, Any]] = []
        audits: list[dict[str, Any]] = []
        for item in items:
            sk = str(item.get("SK", ""))
            if sk == "META":
                meta = item
            elif sk.startswith("PING#"):
                pings.append(item)
            elif sk.startswith("RESCUE#"):
                rescues.append(item)
            elif sk.startswith("AUDIT#"):
                audits.append(item)
        if not meta:
            return None
        pings.sort(key=lambda x: x.get("SK", ""))
        rescues.sort(key=lambda x: x.get("created_at", ""), reverse=True)
        audits.sort(key=lambda x: x.get("SK", ""), reverse=True)
        return {"trip": meta, "pings": pings, "rescues": rescues, "audits": audits}

    def list_active_trips(self, limit: int = 25) -> list[dict[str, Any]]:
        from boto3.dynamodb.conditions import Key  # type: ignore[import-untyped]

        results: list[dict[str, Any]] = []
        remaining = max(1, int(limit))
        query_kwargs: dict[str, Any] = {
            "IndexName": "GSI1",
            "KeyConditionExpression": Key("GSI1PK").eq("STATUS#ACTIVE"),
            "Limit": remaining,
        }
        while remaining > 0:
            resp = self._table.query(**query_kwargs)
            batch = [_from_dynamo(i) for i in resp.get("Items", [])]
            results.extend(batch[:remaining])
            remaining = limit - len(results)
            last_key = resp.get("LastEvaluatedKey")
            if not last_key or remaining <= 0:
                break
            query_kwargs["ExclusiveStartKey"] = last_key
            query_kwargs["Limit"] = remaining
        return results
