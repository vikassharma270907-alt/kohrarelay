# KohraRelay — Winter Fog Train-Connection Rescue & Bilingual Family Relay

> **WeMakeDevs × AWS Winter Hacks 2026** (Bharat Builds Tour — Stop 3)  
> **Live App (Zero Login):** **https://main.d63d1fshq3nyp.amplifyapp.com** · **Region:** `ap-south-1` (Mumbai) · **Idle Cost:** `$0.00/month`  
> **Live API:** `https://2b1t6y82pf.execute-api.ap-south-1.amazonaws.com` · **Corridors:** `BPL → NDLS → DDN` & `CNB → NDLS → UMB`

[![Pure Core Tests](https://img.shields.io/badge/pytest-53%2F53%20passing-10b981)](#4-local-quickstart--verification)
[![Backtest FNR](https://img.shields.io/badge/false--clear%20rate-18.8%25%20vs%2081.2%25-2563eb)](EVALUATION.md)
[![AWS Region](https://img.shields.io/badge/AWS-ap--south--1%20Mumbai-2563eb)](ARCHITECTURE.md)
[![Cedar Guard](https://img.shields.io/badge/AWS%20Cedar-fail--closed%206%20rules-dc2626)](ARCHITECTURE.md#2-model-proposes-code-decides--6-rule-fail-closed-cedar-boundary)
[![Idle Cost](https://img.shields.io/badge/Idle%20Cost-%240.00%2Fmonth-0f172a)](#5-audited-500-run-cost-model-ap-south-1)
[![License: MIT](https://img.shields.io/badge/License-MIT-slate)](LICENSE)

---

## 1. Problem & Winter User

Every December across North India's Indo-Gangetic rail corridors, dense radiation fog triggers cascading delays (e.g., Delhi visibility dropped to **600 m at Safdarjung** and **1,000 m at Palam** with IMD yellow alerts on December 17, 2026).

Students travelling home for winter break and elderly parents taking **two connecting trains** face a stressful 2:00 AM decision over patchy mobile signal:
- **Will I miss my connecting train?**
- **When should I pivot to an alternate train or overnight Volvo bus?**
- **Who needs to hold or update my station pickup?**

Standard trackers display a single stale delay (`"running 38 min late, updated 38 min ago"`), leaving travelers guessing. **KohraRelay** turns stale telemetry and live Open-Meteo corridor fog into **one calm, actionable state**: `GREEN` (Safe), `AMBER` (Watch), or `RED` (Rescue Active) — paired with verified backup options, **IRCTC Rule 13(3) TDR guidance**, **EN/HI Polly Kajal voice briefs**, and a zero-install **`?role=family` QR relay**.

---

## 2. Hard Problem Solved & Key Capabilities

All risk math lives inside [`backend/src/kohrarelay/risk_engine.py`](backend/src/kohrarelay/risk_engine.py) with **ONLY `import math`** (zero AWS SDK or LLM imports):

1. **IMD Fog Severity `S_fog ∈ [0, 1]`**: Visibility bands (`≤50 m` Very Dense, `50–200 m` Dense, `200–500 m` Moderate, `500–1,000 m` Shallow, `>1,000 m` Clear/Mist), dew-point depression `ΔT`, calm wind persistence (`<12 km/h`), and WMO codes `45/48`.
2. **Probabilistic Transfer Margin + FogPASS Penalty**: Inflates variance as ping age grows (`σ_stale = √(6² + 1.8a)`), models **FogPASS failure** (`75 → 60 kmph`, `1.25×` fog delay penalty), scales hub transfer time by mobility (`1.0×`–`1.65×`), and computes analytical `P(miss)` via `math.erf`.
3. **Asymmetric Hysteresis Freshness Lock**: At **Palwal (Step 4)**, a `38m`-stale ping lowers point risk to `26.42%`, yet `p10` downside margin remains **`-10.4 min`**. Because `age > 20 min`, KohraRelay **holds `RED`** until a fresh `≤20 min` ping confirms recovery (`RED → AMBER`).
4. **Two Full Fog-Belt Corridors**:
   - **`BPL-NDLS-DDN`** (Bhopal → New Delhi → Dehradun, Dec 17 Golden Replay)
   - **`CNB-NDLS-UMB`** (Kanpur Central → New Delhi → Ambala Cantt)
5. **Counterfactual 4×4 Matrix & IRCTC Rule 13(3) TDR Calculator**: Sweeps 4 mobility tiers × 4 layover deltas (`−15` to `+30m`), compares stale vs. fresh telemetry side-by-side, and computes sample linked-vs-unlinked PNR refund eligibility & filing checklist (`POST /trips/{tripId}/sweep`).
6. **Programmatic Numeric Grounding (`verify_plan_numbers`)**: Verifies option IDs, 5-digit train numbers, `₹` fares, `HH:MM` times, and `%` miss probabilities against tool output; hallucinated Bedrock outputs fall back cleanly to `deterministic_fallback_unverified_output`.
7. **Per-Run Telemetry & FinOps Cost Receipt**: Every rescue plan attaches `telemetry: { latency_ms, input_tokens, output_tokens, est_cost_usd, model_id, is_fallback }` (audited rates for Nova 2 Lite / Nova Lite 1.0; `$0.00` on deterministic fallback; Polly `polly_chars` tracked separately).
8. **Zero-Install Bilingual Family Relay (`?role=family&trip=`)**: Local inline SVG QR code, `EN`/`HI` quick acknowledgments (`"मिल गया"`), WhatsApp share + `≤160c` SMS digest, and a **Simulated Expired Link (`+45m`)** bilingual banner proving stale snapshots never masquerade as live `GREEN`.
9. **Fail-Closed 6-Rule AWS Cedar Audit Drawer**: Live `GET /trips/{tripId}/policy-matrix`, prompt-injection refusal probe, and malformed-policy fail-closed probe (`POST /trips/{tripId}/policy-probe`).

### Verified Dec 17 Golden Replay (`BPL-NDLS-DDN`, `layover=85m`, `NDLS 18±6m`, `elderly 1.5×`)

| Step | Station | Delay / Age | Vis / Band | Severity | `P(miss)` | Margin (`p10`) | State |
|------|---------|-------------|------------|----------|-----------|----------------|-------|
| 1 | Gwalior (`GWL`) | 12m / 5m | 850 m · Shallow | `0.2232` | `0.0016` | `+38.1m` (`+21.5m`) | **GREEN** |
| 2 | Agra Cantt (`AGC`) | 28m / 25m | 320 m · Moderate | `0.6512` | `0.4482` | `+2.5m` (`-22.2m`) | **AMBER** |
| 3 | Mathura Jn (`MTJ`) | 58m / 52m | 48 m · Very Dense | `0.9611` | `0.9374` | `-37.1m` (`-68.0m`) | **RED** (Rescue Fired) |
| 4 | Palwal (`PWL`) | 38m / 38m | 240 m · Moderate | `0.7182` | `0.2642` | `+10.1m` (`-10.4m`) | **RED (Held!)** |

### 30-Case Deterministic Backtest ([`EVALUATION.md`](EVALUATION.md))

| Metric | Naive Point Tracker | KohraRelay (`RED`) |
|--------|--------------------:|-------------------:|
| **TP / FP / TN / FN** | `3 / 0 / 14 / 13` | **`13 / 0 / 14 / 3`** |
| **Recall** | `18.8%` | **`81.2%`** |
| **False-Clear Rate (FNR)** | `81.2%` | **`18.8%`** |
| **False-Alarm Rate (FPR)** | `0.0%` | **`0.0%`** |
| **Brier Score** | `0.4333` | **`0.1832`** |

---

## 3. AWS Architecture (12 Serverless Services in `ap-south-1`)

Full Mermaid diagram, 10 forensic audit fixes (Before → After), 6-pillar Well-Architected delta, and rejected alternatives live in **[`ARCHITECTURE.md`](ARCHITECTURE.md)**.

- **Edge & Realtime:** AWS Amplify Hosting · API Gateway HTTP API v2 (**10 routes**, `10 rps` / burst `20` throttle) · AppSync Events WebSocket (`ka` watchdog, 90d key)
- **Compute & State:** EventBridge Scheduler (`rate 15m` via `GSI1`) · Lambda Python 3.12 ARM64 (zero reserved concurrency for fresh accounts) · DynamoDB Single-Table (`7d` TTL, conditional rescue lock)
- **Orchestration & AI:** Step Functions Standard (`waitForTaskToken`, `90s` ack, explicit `resultPath`, durable `FAILSAFE` status/audit write before `CLOSED`) · AWS Cedar (`cedarpy 4.12.2`, 6 fail-closed rules) · Strands Agents + Amazon Bedrock (`global.amazon.nova-2-lite-v1:0` → `apac.amazon.nova-lite-v1:0` → deterministic fallback)
- **Voice, Alerts & Ops:** Amazon Polly Neural Kajal (`en-IN` & `hi-IN`) · Private S3 Audio Vault (15m presigned URLs) · Amazon SNS · CloudWatch **`KohraRelay-Ops` 5-widget dashboard**

---

## 4. Local Quickstart & Verification

### Pure Core, Cedar, Telemetry & Handler Tests (`53/53 passing`, Zero AWS Account Needed)
```bash
py -3.12 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements-dev.txt "cedarpy>=4.12.2"
backend/.venv/Scripts/python.exe -m pytest backend/tests --ignore=backend/tests/smoke_live.py -v
backend/.venv/Scripts/python.exe backend/scripts/eval_backtest.py
```

### Run Live Interactive App Locally
```bash
# Terminal 1: Local engine (real risk_engine.py + real cedarpy + live Open-Meteo)
backend/.venv/Scripts/python.exe backend/src/kohrarelay/local_server.py

# Terminal 2: React + Vite + Tailwind UI
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` and click **"Replay Dec 17 Fog Night"** (or switch to `CNB → NDLS → UMB`).

### Deploy Full Stack to AWS (`ap-south-1`)
```bash
# 1. Bundle ARM64 CPython 3.12 Lambda dependencies (cedarpy Rust wheel)
pip install --target backend/build/python \
  --platform manylinux2014_aarch64 --implementation cp \
  --python-version 3.12 --only-binary=:all: \
  -r backend/requirements.txt

# 2. Deploy CDK stack (optional: -c alertEmail=you@example.com -c ackTimeoutSec=90)
cd infra
npm install
npx cdk bootstrap aws://<ACCOUNT>/ap-south-1
npx cdk deploy --require-approval never

# 3. Run Live Cloud Smoke Test
python backend/tests/smoke_live.py --api-url <HttpApiUrl>
```

---

## 5. Audited 500-Run Cost Model (`ap-south-1`)

| Scenario | Bedrock | Polly Neural (520 ch/run) | Core Serverless | Total 500 Runs |
|----------|---------|---------------------------|-----------------|----------------|
| Idle post-hackathon | `$0.00` | `$0.00` | `$0.00` | **`$0.00/mo`** |
| Free-Tier Net (Nova Lite 1.0) | `$0.16` | `$0.00` (1M free tier) | `$0.10` | **`$0.26`** |
| Free-Tier Net (Nova 2 Lite ceiling) | `$1.25` | `$0.00` (1M free tier) | `$0.10` | **`$1.35`** |
| Worst-Case Gross (Nova 2 Lite + paid Polly) | `$1.25` | `$4.16` | `$0.10` | **`$5.51`** (2.76% of `$200`) |

---

## 6. Honest Limits & Data Provenance

- **Calibrated Heuristics & Synthetic Backtest:** IMD fog bands are standard; speed penalties, staleness variance growth, hysteresis cutoffs, and the 30-case backtest in [`EVALUATION.md`](EVALUATION.md) are calibrated engineering benchmarks — **not** official Indian Railways operational formulas.
- **No Public IRCTC PNR API:** Train delay pings use explicitly labeled `REPLAY_DEC17`, `REPLAY_CNB-NDLS-UMB`, and `SIMULATED_PING` fixtures paired with real keyless Open-Meteo weather (`LIVE_WEATHER`). Onward alternates are sample fixtures.
- **Honest Out-of-Model Misses:** As documented in [`EVALUATION.md`](EVALUATION.md), `>4h` silent GPS blackouts after a clean ping (`BPL-16`) and unmodeled track diversions under clear skies (`CNB-14`) cannot be caught by weather/variance math alone.
- **No Silent AI Fallbacks:** Unavailable or hallucinated Bedrock outputs are explicitly tagged `deterministic_fallback_bedrock_unavailable` / `deterministic_fallback_unverified_output` with `$0.00` fallback cost receipt.
- **SNS Email Note:** Per-trip `family_email` entries are saved on trip records; live SNS email notifications use the stack-level `-c alertEmail=...` subscription in demo deployments.
- **Benchmark Precedent Corrections:** In our competitive research notes ([`docs/WINNER_INTELLIGENCE_DEEP_DIVE.md`](docs/WINNER_INTELLIGENCE_DEEP_DIVE.md)), note that **Dhuaan** (*Jhadu uthao Parth*) was a **4-person team** (not solo) and **RE-EARTH**'s `29/30` score reflects a **self-published scorecard** (not an official judges' rubric printout).

---

## 7. Companion Documents & License

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — 12-service diagram, 10 audit fixes, 6-rule Cedar table, 6-pillar Well-Architected delta, cost model, and rejected alternatives.
- [`EVALUATION.md`](EVALUATION.md) — 30-case deterministic backtest (`Naive` vs `KohraRelay`) and honest failure matrix.
- [`LICENSE`](LICENSE) — **MIT License** (Copyright 2026 KohraRelay Contributors).
- [`PROMPT.md`](PROMPT.md) · [`BLUEPRINT.md`](BLUEPRINT.md) · [`docs/SUBMISSION_PACK.md`](docs/SUBMISSION_PACK.md) · [`docs/WINNER_INTELLIGENCE_DEEP_DIVE.md`](docs/WINNER_INTELLIGENCE_DEEP_DIVE.md)

---

## 8. Mandatory AI Coding Tools Used Disclosure

In compliance with WeMakeDevs × AWS Winter Hacks 2026 rules, the following AI coding and research tools were used during architecture, implementation, auditing, testing, evaluation, and documentation:
- **Antigravity (Google DeepMind)** — Multi-agent swarm orchestration, full-stack backend/frontend/CDK v2 implementation, `cedarpy 4.12.2` policy verification, `pytest` and deterministic backtest authoring, code auditing, and documentation (`README.md`, `ARCHITECTURE.md`, `EVALUATION.md`).
- *(Update this list before submitting if additional tools such as Claude Code, Kiro, Cursor, or Codex are used during final deployment or demo polish.)*
