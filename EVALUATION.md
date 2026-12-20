# KohraRelay Evaluation Backtest & Honest Failure Matrix

Deterministic, zero-AWS synthetic evaluation comparing a **Naive Point Tracker** against **KohraRelay Freshness-Locked Hysteresis** on the exact pure-Python risk engine (`backend/src/kohrarelay/risk_engine.py`).

> **Reproduce locally (zero AWS calls, deterministic):**
> ```bash
> backend/.venv/Scripts/python.exe backend/scripts/eval_backtest.py
> # Machine-readable JSON:
> backend/.venv/Scripts/python.exe backend/scripts/eval_backtest.py --json
> ```

---

## 1. Benchmark Design (30 Cases, Two Corridors)

- **Corridors:** `BPL-NDLS-DDN` (**16 cases**) and `CNB-NDLS-UMB` (**14 cases**)
- **Ground-truth balance:** **16 actual missed connections** · **14 actual made connections**
- **Categories covered:** normal runs, radiation fog spirals (incl. `FogPASS` inactive 75→60 kmph penalty), stale optimistic pings (34–50 min old), fresh recovery pings (8–15 min old), extreme delays, tight cutoffs (`≤90 min`), **and 2 genuine out-of-model hard misses** (`>4h` GPS blackout and unmodeled track diversion).
- **Binary alert definition:** `RED` = rescue alert fired or held; `AMBER` = watchlist only (counted separately for transparency).
- **Brier score:** mean squared error `(p - y)^2` across all 30 cases (`0.0000` is perfect). Naive uses binary `1.0/0.0`; KohraRelay uses analytical `p_miss`.

> **Honesty Caveat:** This is a **synthetic engineering benchmark** designed to stress-test fog delay variance, staleness locking, and boundary conditions — **not** an empirical audit of live Indian Railways PNR outcomes.

---

## 2. Head-to-Head Results

| Metric | Naive Point Tracker | KohraRelay Freshness-Locked (`RED`) | Delta |
|--------|--------------------:|------------------------------------:|------:|
| **TP / FP / TN / FN** | `3 / 0 / 14 / 13` | **`13 / 0 / 14 / 3`** | **+10 TP, −10 FN** |
| **Precision** | `100.0%` | **`100.0%`** | `0.0 pp` |
| **Recall** | `18.8%` | **`81.2%`** | **`+62.4 pp`** |
| **False-Clear Rate (FNR)** | `81.2%` | **`18.8%`** | **`−62.4 pp`** |
| **False-Alarm Rate (FPR)** | `0.0%` | **`0.0%`** | `0.0 pp` |
| **Brier Score** | `0.4333` | **`0.1832`** | **`−0.2501`** |

- **KohraRelay `AMBER` watchlist cases:** `7` (kept visible to passengers without triggering disruptive `RED` family escalations).
- **Why Naive collapses:** A standard tracker only checks `layover − (reported_delay + base_transfer × mobility) < 0`. It misses **every fog spiral** where the remaining corridor lies in dense fog, and **every stale optimistic ping** (e.g., Palwal `38m` late at `38m` age, Anand Vihar `38m` late at `34m` age) where uncertainty dominates point margin.

---

## 3. Explicit Missed-Case Breakdown

### Naive Point Tracker — 13 False Negatives (`FN`)
- **Radiation fog spirals (5):** `BPL-06`, `BPL-07`, `BPL-08`, `CNB-06` (plus `BPL-15`/`CNB-13` edge cutoffs below)
- **Stale optimistic pings (5):** `BPL-09`, `BPL-10`, `BPL-11`, `CNB-07`, `CNB-08`
- **Edge cutoffs (2):** `BPL-15`, `CNB-13`
- **Out-of-model hard misses (2):** `BPL-16`, `CNB-14`

### KohraRelay Freshness-Locked Hysteresis — 3 False Negatives (`FN`)

| Case ID | Corridor | Category | State | `p_miss` | Honest Root Cause |
|---------|----------|----------|-------|---------:|-------------------|
| `BPL-15` | `BPL-NDLS-DDN` | `edge_cutoff` | `AMBER` | `0.5174` | Tight `75m` cutoff with moderate fog ahead; flagged `AMBER` watchlist, sitting just below the `0.55` cutoff-escalated `RED` trigger (`≤90m`). |
| `BPL-16` | `BPL-NDLS-DDN` | `hard_miss_blackout` | `GREEN` | `0.0090` | **Genuine hard miss:** `250 min` (`>4h`) GPS blackout after a clean `10m` delay / `1,500m` visibility ping masks an unannounced `95m` stall. Variance inflation (`σ_stale = √(36 + 1.8a)`) alone cannot detect a discontinuous stall after a healthy `GREEN` ping. |
| `CNB-14` | `CNB-NDLS-UMB` | `hard_miss_diversion` | `GREEN` | `0.0000` | **Genuine hard miss:** Unmodeled track diversion/blockage creates a `+110m` jump under clear skies (`1,600m` vis) with a fresh `5m` ping. No meteorological or staleness model can anticipate non-weather rail incidents. |

---

## 4. Operational Mitigations for Known Limits

1. **Blackout Blind Spot (`BPL-16`):** Add a standalone UI/ops heartbeat warning whenever `telemetry_age_min > 120` regardless of `p_miss` (do not silently display `GREEN`).
2. **Boundary Sensitivity (`BPL-15`):** `AMBER` surfaces backup options and station accessibility hints early — even when family escalation stays quiet.
3. **Non-Weather Disruptions (`CNB-14`):** Rescue cards always display official **NTES / Rail Madad `139`** verification links and an explicit `valid_until_ist` expiry window.
