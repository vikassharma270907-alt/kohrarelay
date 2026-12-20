"""Post-deploy live HTTPS smoke test (Gate 3) against deployed API Gateway URL.

Usage:
  python backend/tests/smoke_live.py --api-url https://<id>.execute-api.ap-south-1.amazonaws.com
"""

from __future__ import annotations

import argparse
import sys
import time
import requests


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api-url", required=True, help="Deployed HTTP API base URL")
    args = parser.parse_args()
    base = args.api_url.rstrip("/")

    print(f"[1/7] Checking GET {base}/health ...")
    hr = requests.get(f"{base}/health", timeout=15)
    hr.raise_for_status()
    health = hr.json()
    assert health.get("ok") is True, f"Unhealthy response: {health}"
    print(f"      ok=True mode={health.get('mode')} region={health.get('region')} cedar={health.get('cedar')}")

    print(f"[2/7] Seeding Dec 17 Fog Night replay via POST {base}/demo/replay-dec17 ...")
    r = requests.post(f"{base}/demo/replay-dec17", json={"corridor_id": "BPL-NDLS-DDN"}, timeout=15)
    r.raise_for_status()
    trip_id = r.json()["tripId"]
    print(f"      tripId = {trip_id}")

    print("[3/7] Running 4 golden checkpoints (GWL -> AGC -> MTJ -> PWL) ...")
    expected_states = ["GREEN", "AMBER", "RED", "RED"]
    for step_idx, exp in enumerate(expected_states, start=1):
        sr = requests.post(
            f"{base}/trips/{trip_id}/step",
            json={"checkpoint_step": step_idx},
            timeout=20,
        )
        sr.raise_for_status()
        data = sr.json()
        got = data["risk_state"]
        p_miss = data["ping"]["risk"]["p_miss"]
        print(f"      Step {step_idx}: state={got} (expected {exp}), p_miss={p_miss}, rescue={data['rescue_launched']}")
        assert got == exp, f"Step {step_idx} state mismatch: {got} != {exp}"

    print("[4/7] Verifying GET /trips/{tripId}/policy-matrix + Cedar probes ...")
    mr = requests.get(f"{base}/trips/{trip_id}/policy-matrix", timeout=15)
    mr.raise_for_status()
    mat_body = mr.json()
    assert mat_body["matrix"]["summary"]["fail_closed_verified"] is True, f"Matrix failed closed check: {mat_body}"
    print(
        f"      matrix total={mat_body['matrix']['summary']['total']} "
        f"allow={mat_body['matrix']['summary']['allow_count']} "
        f"deny={mat_body['matrix']['summary']['deny_count']}"
    )

    pr = requests.post(
        f"{base}/trips/{trip_id}/policy-probe",
        json={"action": "cancel_ticket", "passenger_ack_timed_out": True},
        timeout=15,
    )
    pr.raise_for_status()
    dec = pr.json()["decision"]
    assert dec["allowed"] is False and dec["decision"] == "DENY", f"Expected DENY, got {dec}"
    print(f"      Cedar decision={dec['decision']} policies={dec['policy_ids']}")

    print("[5/7] Polling GET /trips/{tripId} up to 45s for rescue status OPEN/ESCALATED ...")
    latest = None
    deadline = time.time() + 45.0
    while time.time() < deadline:
        gr = requests.get(f"{base}/trips/{trip_id}", timeout=15)
        gr.raise_for_status()
        bundle = gr.json()
        latest = bundle.get("latest_rescue")
        if latest and latest.get("status") in ("OPEN", "ESCALATED"):
            break
        time.sleep(2.0)

    assert latest is not None, "Expected rescue record after Step 3 RED transition"
    assert latest.get("status") in ("OPEN", "ESCALATED"), (
        f"Rescue did not reach OPEN/ESCALATED within 45s: status={latest.get('status')}"
    )
    print(f"      rescue status={latest.get('status')} plan_source={latest.get('plan_source')}")

    print("[6/7] Calling POST /acknowledge to release waitForTaskToken ...")
    ar = requests.post(
        f"{base}/trips/{trip_id}/acknowledge",
        json={
            "actor": "passenger",
            "selected_option_id": "ALT-TRAIN-12401",
            "ack_note": "Smoke test verified",
        },
        timeout=15,
    )
    ar.raise_for_status()
    print(f"      ack ok={ar.json().get('ok')} status={ar.json().get('status')}")

    print("[7/7] Re-fetching GET /trips/{tripId} to verify audit trail ...")
    gr2 = requests.get(f"{base}/trips/{trip_id}", timeout=15)
    gr2.raise_for_status()
    audits = gr2.json().get("audits", [])
    print(f"      audit rows={len(audits)} pings={len(gr2.json().get('pings', []))}")
    print("ALL LIVE SMOKE CHECKS PASSED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
