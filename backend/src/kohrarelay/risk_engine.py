"""Deterministic fog severity, transfer-margin risk, and hysteresis controller.

PURE CORE INVARIANT:
This module intentionally imports ONLY Python's standard `math` module.
Zero AWS SDK (boto3), network, or LLM imports are permitted here.

Engineering Honesty Note:
Visibility bands follow IMD terminology (Very Dense <=50 m, Dense 50-200 m,
Moderate 200-500 m, Shallow 500-1000 m, Clear/Mist >1000 m). The speed-penalty
coefficient (0.28 min/km), FogPASS degradation factor (1.25x for 75->60 kmph),
staleness variance growth, and hysteresis thresholds are KohraRelay's calibrated
engineering heuristics, not an official Indian Railways operational formula.
"""

import math


def _require_finite(value: float, name: str) -> float:
    """Validate that a numeric input is not a bool and is finite (no NaN/Inf)."""
    if isinstance(value, bool):
        raise ValueError(f"{name} must be a numeric value, not bool")
    try:
        out = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be a finite number") from exc
    if not math.isfinite(out):
        raise ValueError(f"{name} must be finite (got {value!r})")
    return out


def compute_fog_severity(
    visibility_m: float,
    temp_c: float,
    dew_point_c: float,
    wind_kmh: float,
    weather_code: int,
) -> dict:
    """Map meteorological observations to a normalized fog severity in [0, 1]."""
    vis = max(0.0, _require_finite(visibility_m, "visibility_m"))
    temp = _require_finite(temp_c, "temp_c")
    dew = _require_finite(dew_point_c, "dew_point_c")
    wind = max(0.0, _require_finite(wind_kmh, "wind_kmh"))
    if isinstance(weather_code, bool):
        raise ValueError("weather_code must be an integer, not bool")
    code = int(_require_finite(weather_code, "weather_code"))

    spread = max(0.0, temp - dew)

    if vis <= 50:
        vis_score, imd_band = 1.0, "VERY_DENSE_FOG"
    elif vis <= 200:
        vis_score, imd_band = 0.75 + 0.25 * (200.0 - vis) / 150.0, "DENSE_FOG"
    elif vis <= 500:
        vis_score, imd_band = 0.45 + 0.30 * (500.0 - vis) / 300.0, "MODERATE_FOG"
    elif vis <= 1000:
        vis_score, imd_band = 0.20 + 0.25 * (1000.0 - vis) / 500.0, "SHALLOW_FOG"
    else:
        vis_score, imd_band = (
            max(0.0, 0.20 * math.exp(-(vis - 1000.0) / 1500.0)),
            "CLEAR_OR_MIST",
        )

    spread_factor = max(0.0, min(1.0, (3.0 - spread) / 3.0))
    calm_factor = max(0.0, min(1.0, (12.0 - wind) / 12.0))
    wmo_bonus = 0.15 if code in (45, 48) else 0.0

    severity = min(1.0, 0.65 * vis_score + 0.20 * spread_factor * calm_factor + wmo_bonus)

    return {
        "severity": round(severity, 4),
        "imd_band": imd_band,
        "dew_point_spread_c": round(spread, 2),
        "vis_score": round(vis_score, 4),
    }


def compute_connection_risk(
    scheduled_layover_min: float,
    reported_delay_min: float,
    telemetry_age_min: float,
    remaining_distance_km: float,
    corridor_fog_severity: float,
    station_base_transfer_min: float,
    station_transfer_std_min: float,
    mobility_multiplier: float = 1.0,
    leg2_expected_delay_min: float = 0.0,
    leg2_delay_std_min: float = 5.0,
    fogpass_active: bool = True,
) -> dict:
    """Compute analytical missed-connection probability and p10-p90 margin band."""
    layover = _require_finite(scheduled_layover_min, "scheduled_layover_min")
    delay = _require_finite(reported_delay_min, "reported_delay_min")
    age = max(0.0, _require_finite(telemetry_age_min, "telemetry_age_min"))
    dist = max(0.0, _require_finite(remaining_distance_km, "remaining_distance_km"))
    fog_sev = max(0.0, min(1.0, _require_finite(corridor_fog_severity, "corridor_fog_severity")))
    base_transfer = max(0.0, _require_finite(station_base_transfer_min, "station_base_transfer_min"))
    transfer_std = max(0.0, _require_finite(station_transfer_std_min, "station_transfer_std_min"))
    mob = resolve_mobility_multiplier(mobility_multiplier)
    leg2_delay = _require_finite(leg2_expected_delay_min, "leg2_expected_delay_min")
    leg2_std = max(0.0, _require_finite(leg2_delay_std_min, "leg2_delay_std_min"))

    extra_fog_mu = dist * (fog_sev ** 1.6) * 0.28
    if not bool(fogpass_active):
        # Models FogPASS failure speed restriction drop (75 kmph -> 60 kmph => 1.25x delay penalty)
        extra_fog_mu *= 1.25
    extra_fog_sigma = 0.40 * extra_fog_mu + 4.0 * fog_sev
    telemetry_sigma = math.sqrt(6.0 ** 2 + 1.8 * age)
    transfer_mu = base_transfer * mob
    transfer_sigma = transfer_std * mob

    total_leg1_delay_mu = delay + extra_fog_mu
    total_leg1_delay_var = telemetry_sigma ** 2 + extra_fog_sigma ** 2

    margin_mu = (layover + leg2_delay) - (total_leg1_delay_mu + transfer_mu)
    margin_var = total_leg1_delay_var + (transfer_sigma ** 2) + (leg2_std ** 2)
    margin_sigma = math.sqrt(max(1e-6, margin_var))

    p_miss = 0.5 * (1.0 + math.erf((-margin_mu / margin_sigma) / math.sqrt(2.0)))

    confidence = (
        "HIGH"
        if age <= 15
        else ("MEDIUM" if age <= 45 else "LOW_STALE")
    )

    return {
        "p_miss": round(p_miss, 4),
        "expected_margin_min": round(margin_mu, 1),
        "margin_std_min": round(margin_sigma, 1),
        "p10_margin_min": round(margin_mu - 1.28155 * margin_sigma, 1),
        "p90_margin_min": round(margin_mu + 1.28155 * margin_sigma, 1),
        "expected_extra_fog_delay_min": round(extra_fog_mu, 1),
        "effective_transfer_min": round(transfer_mu, 1),
        "telemetry_confidence": confidence,
        "fogpass_active": bool(fogpass_active),
    }


def evaluate_hysteresis_state(
    prev_state: str,
    p_miss: float,
    telemetry_age_min: float,
    minutes_to_leg2_cutoff: float,
) -> dict:
    """Asymmetric hysteresis controller with a freshness lock on RED recovery."""
    prob = max(0.0, min(1.0, _require_finite(p_miss, "p_miss")))
    age = max(0.0, _require_finite(telemetry_age_min, "telemetry_age_min"))
    cutoff = _require_finite(minutes_to_leg2_cutoff, "minutes_to_leg2_cutoff")

    normalized_prev = str(prev_state or "").strip().upper()
    if normalized_prev == "":
        normalized_prev = "GREEN"

    if normalized_prev == "GREEN":
        if prob >= 0.70 or (prob >= 0.55 and cutoff <= 90):
            new_state = "RED"
        elif prob >= 0.35:
            new_state = "AMBER"
        else:
            new_state = "GREEN"
    elif normalized_prev == "AMBER":
        if prob >= 0.70 or (prob >= 0.55 and cutoff <= 90):
            new_state = "RED"
        elif prob < 0.23:
            new_state = "GREEN"
        else:
            new_state = "AMBER"
    elif normalized_prev == "RED":
        new_state = "AMBER" if (prob < 0.48 and age <= 20) else "RED"
    else:
        # Unrecognized non-empty state fails safe to RED
        new_state = "RED"

    return {
        "prev_state": normalized_prev,
        "new_state": new_state,
        "state_changed": new_state != normalized_prev,
        "trigger_rescue_workflow": (new_state == "RED" and normalized_prev != "RED"),
    }


MOBILITY_MULTIPLIERS = {
    "standard": 1.0,
    "family_luggage": 1.35,
    "elderly": 1.5,
    "wheelchair": 1.65,
}


def resolve_mobility_multiplier(mobility: str | float) -> float:
    """Resolve mobility label or numeric multiplier safely (rejects bool/NaN/Inf)."""
    if isinstance(mobility, bool):
        raise ValueError("mobility multiplier cannot be bool")
    if isinstance(mobility, (int, float)):
        val = _require_finite(mobility, "mobility_multiplier")
        return float(max(0.8, min(2.5, val)))
    return MOBILITY_MULTIPLIERS.get(str(mobility).strip().lower(), 1.0)


def compute_counterfactual_matrix(
    scheduled_layover_min: float,
    reported_delay_min: float,
    telemetry_age_min: float,
    remaining_distance_km: float,
    corridor_fog_severity: float,
    station_base_transfer_min: float,
    station_transfer_std_min: float,
    minutes_to_leg2_cutoff: float,
    leg2_expected_delay_min: float = 0.0,
    leg2_delay_std_min: float = 5.0,
    fogpass_active: bool = True,
    focus_mobility: str | float = "elderly",
) -> dict:
    """Sweep mobility tiers x layover deltas and stale-vs-fresh telemetry comparison."""
    mobilities = ["standard", "family_luggage", "elderly", "wheelchair"]
    layover_deltas_min = [-15, 0, 15, 30]
    cells: list[list[dict]] = []

    for mob in mobilities:
        row: list[dict] = []
        mob_mult = resolve_mobility_multiplier(mob)
        for delta in layover_deltas_min:
            layover_min = max(0.0, _require_finite(scheduled_layover_min, "scheduled_layover_min") + delta)
            cutoff_min = _require_finite(minutes_to_leg2_cutoff, "minutes_to_leg2_cutoff") + delta
            risk = compute_connection_risk(
                scheduled_layover_min=layover_min,
                reported_delay_min=reported_delay_min,
                telemetry_age_min=telemetry_age_min,
                remaining_distance_km=remaining_distance_km,
                corridor_fog_severity=corridor_fog_severity,
                station_base_transfer_min=station_base_transfer_min,
                station_transfer_std_min=station_transfer_std_min,
                mobility_multiplier=mob_mult,
                leg2_expected_delay_min=leg2_expected_delay_min,
                leg2_delay_std_min=leg2_delay_std_min,
                fogpass_active=fogpass_active,
            )
            hys = evaluate_hysteresis_state("GREEN", risk["p_miss"], telemetry_age_min, cutoff_min)
            row.append(
                {
                    "mobility": mob,
                    "layover_min": round(layover_min, 1),
                    "p_miss": risk["p_miss"],
                    "expected_margin_min": risk["expected_margin_min"],
                    "state": hys["new_state"],
                }
            )
        cells.append(row)

    current_age = max(0.0, _require_finite(telemetry_age_min, "telemetry_age_min"))
    stale_age_min = current_age if current_age > 20.0 else 38.0
    fresh_age_min = 15.0
    focus_mult = resolve_mobility_multiplier(focus_mobility)

    stale_risk = compute_connection_risk(
        scheduled_layover_min=scheduled_layover_min,
        reported_delay_min=reported_delay_min,
        telemetry_age_min=stale_age_min,
        remaining_distance_km=remaining_distance_km,
        corridor_fog_severity=corridor_fog_severity,
        station_base_transfer_min=station_base_transfer_min,
        station_transfer_std_min=station_transfer_std_min,
        mobility_multiplier=focus_mult,
        leg2_expected_delay_min=leg2_expected_delay_min,
        leg2_delay_std_min=leg2_delay_std_min,
        fogpass_active=fogpass_active,
    )
    fresh_risk = compute_connection_risk(
        scheduled_layover_min=scheduled_layover_min,
        reported_delay_min=reported_delay_min,
        telemetry_age_min=fresh_age_min,
        remaining_distance_km=remaining_distance_km,
        corridor_fog_severity=corridor_fog_severity,
        station_base_transfer_min=station_base_transfer_min,
        station_transfer_std_min=station_transfer_std_min,
        mobility_multiplier=focus_mult,
        leg2_expected_delay_min=leg2_expected_delay_min,
        leg2_delay_std_min=leg2_delay_std_min,
        fogpass_active=fogpass_active,
    )
    stale_hys = evaluate_hysteresis_state("RED", stale_risk["p_miss"], stale_age_min, minutes_to_leg2_cutoff)
    fresh_hys = evaluate_hysteresis_state("RED", fresh_risk["p_miss"], fresh_age_min, minutes_to_leg2_cutoff)

    return {
        "mobilities": mobilities,
        "layover_deltas_min": layover_deltas_min,
        "cells": cells,
        "stale_vs_fresh": {
            "stale_age_min": round(stale_age_min, 1),
            "fresh_age_min": round(fresh_age_min, 1),
            "stale_p_miss": stale_risk["p_miss"],
            "fresh_p_miss": fresh_risk["p_miss"],
            "stale_state": stale_hys["new_state"],
            "fresh_state": fresh_hys["new_state"],
            "freshness_lock_active": stale_hys["new_state"] == "RED" and fresh_hys["new_state"] != "RED",
        },
        "fogpass_active": bool(fogpass_active),
    }


def compute_tdr_advisory(
    linked_pnr: bool,
    leg1_delay_min: float,
    p_miss: float,
    ticket_fare_inr: float = 1450.0,
    leg2_delay_min: float = 0.0,
) -> dict:
    """Deterministic IRCTC Rule 13(3)-style connecting-ticket TDR sample advisory."""
    linked = bool(linked_pnr)
    delay1 = max(0.0, _require_finite(leg1_delay_min, "leg1_delay_min"))
    prob = max(0.0, min(1.0, _require_finite(p_miss, "p_miss")))
    fare = max(0.0, _require_finite(ticket_fare_inr, "ticket_fare_inr"))
    delay2 = max(0.0, _require_finite(leg2_delay_min, "leg2_delay_min"))

    if linked:
        if delay1 >= 180.0 or prob >= 0.55:
            eligible_status = "LIKELY_ELIGIBLE_LINKED_PNR"
            estimated_refund_inr = round(fare)
            clerkage_inr = 0
            filing_window_label = "File TDR within 3 hours of Leg-1 actual arrival at junction"
            checklist = [
                "Verify both legs are booked as linked connecting-journey PNRs.",
                "Record actual Leg-1 arrival time (NTES / station arrival slip).",
                "Do not board original Leg-2 berth before submitting the TDR.",
                "File TDR under 'Connecting Journey Missed' within 3 hours of arrival.",
            ]
        else:
            eligible_status = "MONITORING_LINKED_PNR"
            estimated_refund_inr = 0
            clerkage_inr = 0
            filing_window_label = (
                "Full refund applies only if Leg-1 delay actually causes missed Leg-2 (file within 3h)."
            )
            checklist = [
                "Keep linked PNR screenshot ready in case fog worsens.",
                "Track actual Leg-1 arrival timestamp vs Leg-2 departure.",
                "If connection is missed, file TDR within 3 hours (zero clerkage).",
            ]
    else:
        if delay2 >= 180.0:
            eligible_status = "LEG2_DELAY_REFUND_ELIGIBLE"
            estimated_refund_inr = round(fare)
            clerkage_inr = 0
            filing_window_label = "File TDR before actual departure of Leg-2 train (Leg-2 delayed >= 3 hours)"
            checklist = [
                "Unlinked PNRs do not qualify for missed-connection refunds.",
                "Because Leg-2 itself is >=180 min late, file TDR before Leg-2 departs.",
                "Do not travel on Leg-2 if claiming the full delay refund.",
            ]
        else:
            eligible_status = "UNLINKED_NO_CONNECTION_REFUND"
            estimated_refund_inr = 0
            clerkage_inr = round(min(fare, 60.0))
            filing_window_label = (
                "Rs. 0 missed-connection refund on unlinked PNRs unless Leg-2 itself is >=3h late"
            )
            checklist = [
                "Separate PNRs carry zero missed-connection refund protection.",
                "Check Leg-2 live status: refund applies only if Leg-2 runs >=180 min late.",
                "Manual cancellation before chart prep incurs standard clerkage.",
                "Link winter transfers on a single connecting PNR when booking next time.",
            ]

    return {
        "linked_pnr": linked,
        "eligible_status": eligible_status,
        "estimated_refund_inr": estimated_refund_inr,
        "filing_window_label": filing_window_label,
        "clerkage_inr": clerkage_inr,
        "checklist": checklist,
        "disclaimer": (
            "Sample guidance modeled on IRCTC Rule 13(3) connecting-journey concepts; "
            "verify live eligibility with IRCTC/139. Not official Indian Railways adjudication."
        ),
    }


def _parse_hhmm_from_iso(observed_hour_ist: str | None) -> tuple[int, int] | None:
    if not observed_hour_ist or not isinstance(observed_hour_ist, str):
        return None
    text = observed_hour_ist.strip()
    tz_shift_min = 0
    if "T" in text:
        time_part = text.split("T", 1)[1]
        if time_part.endswith("Z"):
            tz_shift_min = 330
            time_part = time_part[:-1]
        elif "+" in time_part or "-" in time_part:
            sep = "+" if "+" in time_part else "-"
            main_t, off = time_part.rsplit(sep, 1)
            off_parts = off.split(":")
            if len(off_parts) >= 2:
                try:
                    sign = 1 if sep == "+" else -1
                    off_min = sign * (int(off_parts[0][:2]) * 60 + int(off_parts[1][:2]))
                    tz_shift_min = 330 - off_min
                    time_part = main_t
                except ValueError:
                    pass
    else:
        time_part = text
    parts = time_part.split(":")
    if len(parts) < 2:
        return None
    try:
        hh = int(parts[0][:2])
        mm = int(parts[1][:2])
    except ValueError:
        return None
    if 0 <= hh < 24 and 0 <= mm < 60:
        if tz_shift_min:
            shifted = (hh * 60 + mm + tz_shift_min) % 1440
            return divmod(shifted, 60)
        return hh, mm
    return None


def build_alert_expiry(
    observed_hour_ist: str | None,
    valid_minutes: int = 20,
    risk_state: str = "RED",
) -> dict:
    """Compute an IST alert expiry window using pure integer arithmetic mod 1440."""
    if isinstance(valid_minutes, bool):
        raise ValueError("valid_minutes cannot be bool")
    window = max(1, int(_require_finite(valid_minutes, "valid_minutes")))
    state = str(risk_state or "RED").strip().upper()
    parsed = _parse_hhmm_from_iso(observed_hour_ist)

    if parsed is None:
        valid_until_ist = f"T+{window}m IST"
        demo_label = (
            f"Valid for {window} min ({state} window) — refresh telemetry before clearing alert"
        )
    else:
        hh, mm = parsed
        total_min = (hh * 60 + mm + window) % 1440
        out_hh, out_mm = divmod(total_min, 60)
        valid_until_ist = f"{out_hh:02d}:{out_mm:02d} IST"
        if state == "RED":
            demo_label = f"RED alert valid until {valid_until_ist} — fresh ping required to downgrade"
        else:
            demo_label = f"Advisory valid until {valid_until_ist} ({state} window)"

    return {
        "valid_until_ist": valid_until_ist,
        "validity_window_min": window,
        "is_expired_demo_label": demo_label,
    }


def _depart_recovery_gain_min(depart_hhmm: str) -> float:
    """Estimate slack gained by switching to a sample alternate departure slot."""
    parsed = _parse_hhmm_from_iso(depart_hhmm)
    if parsed is None:
        return 45.0
    hh, mm = parsed
    mins = hh * 60 + mm
    if 6 <= hh < 20:
        # Daytime corridor slot anchored around a 13:30 baseline Leg-2
        anchor = 13 * 60 + 30
        return float(mins - anchor)
    # Overnight winter corridor anchored around a 22:30 baseline Leg-2
    night_mins = mins + 1440 if hh < 6 else mins
    anchor = 22 * 60 + 30
    return float(night_mins - anchor)


def _default_gate_hint(hub_code: str) -> str:
    hub = str(hub_code or "NDLS").strip().upper()
    if hub == "NDLS":
        return "Paharganj PF1 lifts / Ajmeri Gate PF16 battery cart · Yatri Mitra / Rail Madad 139 (sample)"
    if hub == "NZM":
        return "Sarai Kale Khan east exit covered bay · battery cart via Rail Madad 139 (sample)"
    if hub == "UMB":
        return "Ambala Cantt main concourse PF1 ramp & waiting hall · Rail Madad 139 (sample)"
    return f"{hub} main concourse accessibility desk · Rail Madad 139 (sample)"


def evaluate_alternate_feasibility(
    options: list[dict],
    expected_margin_min: float,
    margin_std_min: float,
    hub_code: str,
    mobility_multiplier: float,
    base_transfer_min: float = 18.0,
) -> list[dict]:
    """Return copies of alternate options enriched with feasibility, buffer_min, and gate_hint."""
    margin_mu = _require_finite(expected_margin_min, "expected_margin_min")
    margin_std = max(5.0, _require_finite(margin_std_min, "margin_std_min"))
    mob = resolve_mobility_multiplier(mobility_multiplier)
    hub = str(hub_code or "NDLS").strip().upper()
    baseline_transfer = max(0.0, _require_finite(base_transfer_min, "base_transfer_min")) * mob

    enriched: list[dict] = []
    for opt in options:
        item = dict(opt)
        walk_min = max(0.0, _require_finite(item.get("transfer_walk_min", 20.0), "transfer_walk_min"))
        scaled_walk = walk_min * mob
        opt_hub = str(item.get("hub_code", hub)).strip().upper()
        hub_penalty = 0.0 if opt_hub == hub else 10.0
        recovery_gain = _depart_recovery_gain_min(str(item.get("depart_hhmm", "23:30")))
        buffer_min = round(margin_mu + recovery_gain - (scaled_walk - baseline_transfer) - hub_penalty, 1)

        if buffer_min >= 20.0 and buffer_min >= 0.6 * margin_std:
            feasibility = "MAKEABLE"
        elif buffer_min >= 0.0:
            feasibility = "TIGHT"
        else:
            feasibility = "AT_RISK"

        item["feasibility"] = feasibility
        item["buffer_min"] = buffer_min
        item["gate_hint"] = str(item.get("gate_hint") or _default_gate_hint(opt_hub))
        enriched.append(item)

    return enriched
