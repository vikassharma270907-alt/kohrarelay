# KohraRelay Architecture & Audit Reference

> **Region:** `ap-south-1` (Mumbai) · **Stack:** AWS CDK v2 (TypeScript) + Python 3.12 ARM64 + React/Vite/Tailwind  
> **Post-Hackathon Idle Cost:** **`$0.00/month`** · **Pure-Core Tests:** `53/53 passing` (see [`EVALUATION.md`](EVALUATION.md) for the 30-case deterministic backtest)

---

## 1. 12-Service `ap-south-1` Serverless Architecture

```mermaid
flowchart LR
  subgraph Edge["Edge & Clients"]
    SPA["Passenger & Family SPA\n(AWS Amplify Hosting)"]
    APIGW["API Gateway HTTP API v2\n(10 routes · 10 rps / burst 20)"]
    WS["AppSync Events WS\n(IAM Publish · API Key Subscribe · ka 60s)"]
  end

  subgraph Core["Deterministic Core"]
    SCH["EventBridge Scheduler\n(rate 15m · GSI1 query)"]
    LMB["Lambda Risk & API Engine\n(Python 3.12 ARM64)"]
    DDB["DynamoDB Single-Table\n(PAY_PER_REQUEST · 7d TTL · Lock)"]
    OM["Open-Meteo Hourly IST\n(keyless LIVE_WEATHER)"]
  end

  subgraph Rescue["Rescue Workflow & Guardrails"]
    SFN["Step Functions Standard\n(waitForTaskToken · 90s ack)"]
    CED["AWS Cedar (cedarpy 4.12.2)\n(6 fail-closed rules)"]
    STR["Strands Agents + Bedrock\n(Nova 2 Lite → Lite 1.0 → Fallback)"]
  end

  subgraph Voice["Voice, Alerts & Observability"]
    POL["Amazon Polly Neural Kajal\n(en-IN & hi-IN)"]
    S3["Private S3 Audio Vault\n(AES-256 · 7d expiry · Presigned)"]
    SNS["Amazon SNS Topic\n(Alerts & Failsafe)"]
    CW["CloudWatch Ops\n(KohraRelay-Ops · 5 widgets)"]
  end

  SPA --> APIGW --> LMB
  SCH --> LMB
  OM --> LMB
  LMB --> DDB
  LMB -->|"RED transition"| SFN
  SFN --> CED --> STR
  SFN --> POL --> S3
  SFN --> SNS
  SFN --> WS --> SPA
  SFN --> CW
  LMB --> CW
```

### API Gateway HTTP API v2 Surface (10 Routes)
`GET /health` · `POST /demo/replay-dec17` · `POST /trips` · `GET /trips/{tripId}` · `POST /trips/{tripId}/step` · `POST /trips/{tripId}/acknowledge` · `POST /trips/{tripId}/contract` · `POST /trips/{tripId}/sweep` · `GET /trips/{tripId}/policy-matrix` · `POST /trips/{tripId}/policy-probe`

---

## 2. "Model Proposes, Code Decides" + 6-Rule Fail-Closed Cedar Boundary

LLMs **never** compute risk probabilities, transition hysteresis states, mutate tickets, or emit unverified numbers:

1. **Deterministic Math (`backend/src/kohrarelay/risk_engine.py`)**: Imports **only** standard `math` (zero `boto3`, network, or LLM imports). Computes IMD fog severity `S_fog ∈ [0,1]`, analytical `P(miss)` via `math.erf`, `p10/p90` margin band, 4×4 counterfactual matrix, FogPASS 75→60 kmph penalty (`1.25×`), IRCTC Rule 13(3) sample TDR guidance, and alert expiry (`mod 1440`).
2. **Pinned Tool Inputs & Numeric Grounding (`backend/src/kohrarelay/rescue_agent.py`)**:
   - The Strands `@tool lookup_onward_alternates` discards LLM-supplied args (`del hub, dest, mob`) and queries verified fixtures pinned strictly to the active trip.
   - `verify_plan_numbers(...)` programmatically validates option IDs, 5-digit train numbers, `₹` fares, `HH:MM` departure/arrival times, and `%` miss probabilities. Any hallucinated token triggers an honest `deterministic_fallback_unverified_output` replacement.
   - Every rescue plan carries a `telemetry` receipt (`latency_ms`, `input_tokens`, `output_tokens`, `est_cost_usd`, `model_id`, `is_fallback`).
3. **Fail-Closed AWS Cedar (`backend/policies/kohrarelay.cedar` + `backend/src/kohrarelay/policy_guard.py`)**:
   - Every diagnostic error, parse error, or runtime exception returns **`DENY` / `FAIL_CLOSED_POLICY_ERROR`** (verified live via `probe_fail_closed()`).

| Policy `@id` | Effect | Guardrail Rule |
|--------------|--------|----------------|
| `permit-agent-readonly-tools` | `permit` | `lookup_alternates` / `generate_voice_brief` only when `resource.trip_active == true`. |
| `permit-passenger-notify-amber-red` | `permit` | `notify_passenger` only in `AMBER` or `RED` while `trip_active == true`. |
| `permit-family-relay-red-escalation` | `permit` | `escalate_family_relay` only in `RED` when `trip_active == true` AND (`passenger_ack_timed_out` OR `family_auto_notify`). |
| `permit-pnr-share-active-trip` | `permit` | `share_pnr_details` scoped strictly to planner agent on active trips. |
| `forbid-autonomous-ticket-mutation` | `forbid` | Hard-blocks `cancel_ticket` and `book_paid_ticket` under all conditions (including prompt injection). |
| `forbid-pnr-share-in-green-quiet-mode` | `forbid` | Hard-blocks `share_pnr_details` in `GREEN` when `privacy_quiet_mode == true`. |

---

## 3. 10 Forensic Audit Fixes (Before → After)

| # | Area | Before (Risk / Bug) | After (Verified Repo Fix) | Exact File(s) |
|---|------|---------------------|---------------------------|---------------|
| 1 | Risk Math Precision | Intermediate rounding could skew `p_miss` & `p10` thresholds | Unrounded float intermediates, finite/non-bool guards, pure `import math` only | `backend/src/kohrarelay/risk_engine.py` |
| 2 | Cedar Entity & `@id` Mapping | Missing concrete `Trip` entity attrs; comments shifted `policy0..N` IDs; silent parse errors | Concrete `Trip` entity builder, comment-stripping `@id(...)` map, `diagnostics.errors` fail-closed `DENY` | `backend/src/kohrarelay/policy_guard.py`, `backend/policies/kohrarelay.cedar` |
| 3 | Bedrock Global CRIS IAM & SDK | Missing empty-region ARN caused `AccessDenied`; streaming broke JSON parsing | All 3 ARNs (`inference-profile/*`, `bedrock:*::foundation-model/amazon.nova-*`, `bedrock:::foundation-model/amazon.nova-*`) + `streaming=False` + `callback_handler=None` | `infra/lib/kohrarelay-stack.ts`, `backend/src/kohrarelay/rescue_agent.py` |
| 4 | Open-Meteo Visibility & TZ | `current.visibility` missing & GMT default misaligned IST fog hours | `hourly=visibility,...&timezone=Asia/Kolkata` + finite/null/short-array guards + nearest-hour match | `backend/src/kohrarelay/weather_client.py` |
| 5 | AppSync Events WS | Wrong export props & dead idle sockets | `httpDns`, `realtimeDns`, `apiKeys['Default'].attrApiKey` (90d), `ka` watchdog, reconnect & 250ms debounce | `infra/lib/kohrarelay-stack.ts`, `backend/src/kohrarelay/events_publisher.py`, `frontend/src/lib/appsyncWs.ts` |
| 6 | Step Functions State & IAM | Missing `resultPath` overwrote input; circular IAM; duplicate executions; silent failsafe | Explicit `resultPath` + `States.ALL` catch on all tasks; durable `FAILSAFE` status/audit write before `CloseRescueIncident`; `KohraRelay*` + `*` callback IAM; DynamoDB conditional lock | `infra/lib/kohrarelay-stack.ts`, `backend/src/kohrarelay/handlers/sfn_tasks_handler.py`, `backend/src/kohrarelay/store.py` |
| 7 | Fresh-Account Concurrency & Throttle | Reserved concurrency fails on accounts with limit=10 | Zero reserved/provisioned concurrency + API GW `CfnStage` throttle (`10 rps`, burst `20`) | `infra/lib/kohrarelay-stack.ts` |
| 8 | Polly Cost & Sentence Limits | Unbounded text inflated Neural char cost or split Devanagari mid-word | `truncate_on_sentence_boundary(..., 900)` supporting `. । ! ?`, `polly_chars` tracking, 520-char/run budget | `backend/src/kohrarelay/voice_brief.py` |
| 9 | `cedarpy` ARM64 Packaging | Local Windows wheel crashes Lambda Linux | `cedarpy>=4.12.2` pinned on Python `3.12` `ARM_64` with explicit `manylinux2014_aarch64` bundling command | `backend/requirements.txt`, `infra/lib/kohrarelay-stack.ts` |
| 10 | Palwal / ANVT Stale-vs-Fresh UI | Judges couldn't interactively prove lock release | 1-click `38m stale RED HELD` vs `15m fresh RED→AMBER` ping toggle on both corridors | `backend/data/dec17_replay.json`, `backend/data/cnb_ndls_umb_replay.json`, `frontend/src/pages/TripCommand.tsx` |

---

## 4. Well-Architected 6-Pillar Self-Audit Delta

| Pillar | Pre-Audit Gap | Post-Audit Hardened Control | Honest Remaining Trade-Off |
|--------|---------------|-----------------------------|----------------------------|
| **Security** | Unvalidated LLM args, permissive IAM, possible policy error pass-through | Fail-closed Cedar 6 rules + concrete entity, pinned tool args, `verify_plan_numbers`, AES-256 private S3 presigned URLs (15m), opaque 500s | API Gateway endpoints are public/zero-login for frictionless hackathon judging (mitigated by throttling & 7d TTL). |
| **Reliability** | Silent failsafe loss before `CLOSED`, duplicate SFN launches, weather crashes | Durable `FAILSAFE` audit/status write (survives DDB failure), DynamoDB conditional lock, 3-tier Bedrock fallback, `WEATHER_FALLBACK` | Single-region (`ap-south-1`); synthetic backtest shows blind spots on `>4h` blackouts and unmodeled track diversions ([`EVALUATION.md`](EVALUATION.md)). |
| **Performance** | Blocking WS publishes, uncached SDK clients | Cached `boto3` clients per container, `2.5s` AppSync publish timeout, `GSI1` active-trip queries (zero scans), ARM64 Lambdas | Cold starts on Python `3.12` + `strands-agents` + `cedarpy` take ~1.5–3s (acceptable for async rescue workflows). |
| **Cost / FinOps** | Uncapped polling & verbose Polly synthesis | `$0.00/mo` idle serverless, 7d DDB/S3 TTL, 10 rps throttle, 900c sentence cap, per-run `telemetry.est_cost_usd` receipt | Worst-case 500-run gross cost (`$5.51`) assumes paid Polly with zero free tier; Nova 2 Lite pricing is an upper-bound estimate. |
| **Operational Excellence** | Opaque agent decisions, missing telemetry | 5-widget `KohraRelay-Ops` CloudWatch dashboard (Lambda, SFN, Bedrock PlanSource, Cedar decisions, Visibility), `smoke_live.py` (`9/9`), `53/53` pytest | Per-trip `family_email` inputs are stored only; live SNS email uses stack-level `-c alertEmail=...`. |
| **Sustainability** | Always-on compute & oversized models | Scale-to-zero Graviton ARM64 Lambdas, on-demand DynamoDB, Nova Lite tiering, deterministic local fallback on `$0` compute | 15m EventBridge poller queries Open-Meteo only when `STATUS#ACTIVE` trips exist in `GSI1`. |

---

## 5. Audited 500-Run Cost Model (`ap-south-1`)

Assumes **520 chars/run** Polly Neural Kajal (`en-IN` + `hi-IN`) and standard rescued-trip token volumes:

| Scenario | Bedrock | Polly Neural (520 ch/run) | Core Serverless | Total (500 Runs) |
|----------|---------|---------------------------|-----------------|------------------|
| **Idle post-hackathon** | `$0.00` | `$0.00` | `$0.00` | **`$0.00/mo`** |
| **Free-Tier Net (Nova Lite 1.0)** (`$0.06 / $0.24` per 1M) | `$0.16` | `$0.00` (1M free tier) | `$0.10` | **`$0.26`** |
| **Free-Tier Net (Nova 2 Lite ceiling)** (`$0.30 / $2.50` per 1M) | `$1.25` | `$0.00` (1M free tier) | `$0.10` | **`$1.35`** |
| **Worst-Case Gross (Nova 2 Lite + paid Polly)** | `$1.25` | `$4.16` | `$0.10` | **`$5.51`** (2.76% of `$200` credits) |

> **Pricing Caveat:** `apac.amazon.nova-lite-v1:0` (`$0.06/1M in`, `$0.24/1M out`) is AWS-published; `global.amazon.nova-2-lite-v1:0` (`$0.30/1M in`, `$2.50/1M out`) is anchored to launch disclosures / upper bounds. Fallback runs always report `est_cost_usd: 0.0`.

---

## 6. Rejected Alternatives & Fresh-Account Traps Mitigated

- **Rejected EC2 / ECS Fargate / RDS:** Violates `$0.00/mo` post-hackathon idle cost and adds VPC/NAT overhead.
- **Rejected LLM-computed risk math:** Non-deterministic probabilities cannot guarantee hysteresis invariants or avoid false-clear flapping at 2:00 AM.
- **Rejected Python `venv` on Windows for Lambda packaging:** Compiled `cedarpy` Rust binaries must target `manylinux2014_aarch64` (`cp312`).
- **Rejected `reservedConcurrentExecutions`:** Triggers CloudFormation rollback on fresh AWS accounts with default account concurrency = `10`.
- **Rejected circular `ApiFn → StateMachine` ARN reference:** Solved via `KohraRelay*` wildcard for `states:StartExecution` and `*` for `states:SendTaskSuccess`/`SendTaskFailure` (required by AWS Step Functions).
- **Rejected external QR image APIs:** Family QR handoff stays 100% local/offline SVG with zero third-party URL leakage.
