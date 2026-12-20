# MASTER BUILD SPECIFICATION: KOHRARELAY (WeMakeDevs × AWS Winter Hacks 2026)

> Copy-paste this entire specification directly into **Claude Code, Kiro, Cursor, or Codex** when deploying or extending **KohraRelay**. All 10 forensic audit defects from the original blueprint have already been patched below.

You are an expert AWS Serverless & Full-Stack Principal Engineer building **KohraRelay**, a live, deployed winter train-connection rescue and bilingual family-relay web application for **WeMakeDevs × AWS Winter Hacks 2026** (hard deadline: Sunday, Dec 20, 2026 at Midnight IST).

Follow every engineering invariant, API contract, IAM policy, and verification gate below with zero shortcuts. Build vertically and pass every hard verification gate before moving to the next phase.

---

## 1. NON-NEGOTIABLE ENGINEERING INVARIANTS

1. **AWS Region & Zero Secrets**: Deploy 100% of AWS cloud resources in `ap-south-1` (Asia Pacific — Mumbai). Zero hardcoded secrets or AWS credentials in git.
2. **Pure Deterministic Core**: All fog severity, probabilistic connection-risk, and asymmetric hysteresis logic MUST live in `backend/src/kohrarelay/risk_engine.py` with ONLY `import math` (ZERO `boto3` or AWS SDK imports). It MUST pass 100% of golden assertions in `backend/tests/test_risk_engine.py` before running `cdk deploy`.
3. **Fail-Closed AWS Cedar Authorization**: Every agent tool call, family relay escalation, and PNR share check MUST pass through `backend/src/kohrarelay/policy_guard.py` using `cedarpy` (`>=4.12.2`, precompiled `manylinux2014_aarch64` wheel for CPython 3.12). Pass the concrete `Trip` entity record inside `entities`. Map `cedarpy`'s sequential `policy0..policyN` IDs to explicit `@id("...")` annotation labels. Any parse, schema, diagnostic, or runtime exception MUST default to `DENY` (`{"allowed": False, "decision": "DENY", "reason": "FAIL_CLOSED_POLICY_ERROR"}`).
4. **No Silent LLM Fallbacks**:
   - Primary Bedrock model: `global.amazon.nova-2-lite-v1:0` (Global Cross-Region Inference from `ap-south-1`).
   - Secondary Bedrock model: `apac.amazon.nova-lite-v1:0` (APAC Geo Cross-Region Inference from `ap-south-1`).
   - Tertiary safeguard: If Bedrock raises `AccessDeniedException`, `ThrottlingException`, `ValidationException`, or any service error, return a verified deterministic rescue plan explicitly tagged `"plan_source": "deterministic_fallback_bedrock_unavailable"` with `"fallback_reason"` and display that exact badge in the UI. NEVER disguise a template as Bedrock output.
5. **Fresh AWS Account Survival Rules**:
   - **NEVER** configure Lambda `reservedConcurrentExecutions` or `provisionedConcurrency` (brand-new AWS accounts have regional concurrency limit = 10 and CloudFormation will roll back). Enforce cost protection via API Gateway default-stage throttling (`CfnStage.defaultRouteSettings = { throttlingRateLimit: 10, throttlingBurstLimit: 20 }`) plus DynamoDB conditional writes (`attribute_not_exists(active_rescue_id)`).
   - **Bedrock Global CRIS IAM (3 Mandatory ARNs)**: Grant `bedrock:InvokeModel` and `bedrock:InvokeModelWithResponseStream` on ALL THREE resource patterns:
     1. `arn:aws:bedrock:*:${this.account}:inference-profile/*`
     2. `arn:aws:bedrock:*::foundation-model/amazon.nova-*`
     3. `arn:aws:bedrock:::foundation-model/amazon.nova-*` *(empty region segment required for Global CRIS dynamic routing)*
   - **No CloudFormation Circular Dependency**: Do NOT call `stateMachine.grantTaskResponse(fn)` if `fn` is invoked by or linked to the same state machine. Grant `states:SendTaskSuccess` and `states:SendTaskFailure` on the explicit wildcard ARN `arn:aws:states:ap-south-1:${this.account}:stateMachine:KohraRelay*`.
   - **Amplify Hosting First**: Deploy the React/Vite SPA on AWS Amplify Hosting (avoid raw CloudFront distributions which can pause pending verification on brand-new AWS accounts).
6. **Strands Agents Non-Streaming Mode**: Instantiate `BedrockModel(..., temperature=0.2, streaming=False)` and `Agent(..., callback_handler=None)` inside Lambda to prevent tool-streaming errors and noisy stdout logs.
7. **Open-Meteo Hourly IST Parsing**: Fetch `hourly=visibility,temperature_2m,dew_point_2m,wind_speed_10m,weather_code&timezone=Asia/Kolkata&forecast_days=1` (NOT `current=visibility`). Match the current IST hour (`YYYY-MM-DDTHH:00`) with fallback index `0`. Visibility is already in metres.
8. **AppSync Events Contract & `ka` Watchdog**: Export `eventApi.httpDns`, `eventApi.realtimeDns`, and `eventApi.apiKeys['Default'].attrApiKey` in CDK. In browser WebSocket `header-<base64url>` auth, set `host` to **`HTTP_DOMAIN`** (NOT `REALTIME_DOMAIN`), replace `+->-`, `/->_`, strip `=`, send events as JSON-stringified strings (max 5/batch), and track 60s `{"type":"ka"}` keep-alives against `connectionTimeoutMs` (300,000 ms).
9. **Step Functions `resultPath` Preservation**: Set explicit `resultPath` on every `LambdaInvoke` and `.addCatch(...)` (`$.planResult`, `$.ackResult`, `$.passengerTimeout`, `$.notifyError`, `$.escalationResult`, `$.escalationError`, `$.failsafeResult`, `$.closeResult`) so `tripId` and `rescueId` are never overwritten.
10. **Radical Data Provenance & AI Disclosure**: Badge every telemetry card as `LIVE_WEATHER`, `REPLAY_DEC17`, `SIMULATED_PING`, or `WEATHER_FALLBACK`. Disclose that IMD visibility bands are standard while `0.28 min/km`, staleness variance, and hysteresis thresholds are calibrated engineering heuristics. Keep commits strictly within Dec 17–20, 2026 and list EVERY AI coding tool used in `README.md`.

---

## 2. GOLDEN VERIFICATION FIXTURE (`layover=85`, `NDLS=18±6`, `mobility=1.5×`)

| Step | Inputs `(delay, age, km, vis, T, Td, wind, wmo, cutoff)` | Exact Expected Outputs |
|------|----------------------------------------------------------|------------------------|
| 1 · GWL | `(12, 5, 310, 850, 9.2, 7.8, 7.0, 2, 250)` | `severity=0.2232`, `SHALLOW_FOG`, `p_miss=0.0016`, `margin=38.1`, `p10=21.5`, `GREEN`, `trigger=False` |
| 2 · AGC | `(28, 25, 195, 320, 7.0, 6.2, 4.5, 45, 160)` | `severity=0.6512`, `MODERATE_FOG`, `p_miss=0.4482`, `margin=2.5`, `p10=-22.2`, `AMBER`, `trigger=False` |
| 3 · MTJ | `(58, 52, 141, 48, 5.1, 5.0, 2.0, 48, 95)` | `severity=0.9611`, `VERY_DENSE_FOG`, `p_miss=0.9374`, `margin=-37.1`, `p10=-68.0`, `RED`, `trigger=True` |
| 4 · PWL (stale) | `(38, 38, 60, 240, 6.0, 5.4, 4.0, 45, 75)` | `severity=0.7182`, `MODERATE_FOG`, `p_miss=0.2642`, `margin=10.1`, `p10=-10.4`, `RED (held)`, `trigger=False` |

> **Rounding rule**: Pass 4-decimal-rounded `fog["severity"]` into `compute_connection_risk(...)` (passing unrounded shifts Step 2 `p_miss` from `0.4482` to `0.4481`).

---

## 3. SEQUENTIAL BUILD & VERIFICATION GATES

1. **Gate 1 (Pure Core + Cedar Local)**: `pytest backend/tests/test_risk_engine.py backend/tests/test_policy_guard.py backend/tests/test_weather_and_agent.py -v` — STOP until 100% pass.
2. **Gate 2 (CDK Synth & Deploy in `ap-south-1`)**: Bundle ARM64 CPython 3.12 wheels (`cedarpy>=4.12.2`), run `cd infra && npm install && npx cdk synth && npx cdk deploy --require-approval never`. Capture `HttpApiUrl`, `AppSyncHttpDomain`, `AppSyncRealtimeDomain`, `AppSyncApiKey`.
3. **Gate 3 (Live Cloud Smoke)**: Confirm SNS email subscription, then run `python backend/tests/smoke_live.py --api-url <HttpApiUrl>`.
4. **Gate 4 (Frontend & Clean-Slate Incognito)**: Populate `frontend/.env.production`, run `npm run build`, deploy to AWS Amplify Hosting, test in a signed-out incognito browser (replay, Palwal 15m fresh ping, EN/HI audio, Cedar probe, 90s escalation).
5. **Gate 5 (Repo Hygiene & Submit Early)**: Confirm zero secrets in git, verify Dec 17–20 commit dates, record <3-min YouTube demo visibly showing AWS Console, verify signed-out YouTube playback, and submit at `wemakedevs.org/aws/winter/submit` before Midnight IST.

---

## 4. QUICK-START COPY-PASTE FOLLOW-UP PROMPTS

### Prompt A — Deploy & Debug `ap-south-1` Stack
```
Inspect infra/lib/kohrarelay-stack.ts and backend/requirements.txt. Bundle Python 3.12 ARM64 deps with --platform manylinux2014_aarch64 --implementation cp --python-version 3.12 --only-binary=:all: into backend/build/python. Run npx cdk synth and npx cdk deploy --require-approval never in ap-south-1 (with -c alertEmail=<EMAIL>). Save all CfnOutputs into frontend/.env.production (never commit .env files) and run python backend/tests/smoke_live.py --api-url <HttpApiUrl>.
```

### Prompt B — Add AWS Builder Center Technical Post
```
Read README.md, backend/src/kohrarelay/risk_engine.py, backend/policies/kohrarelay.cedar, and infra/lib/kohrarelay-stack.ts. Draft a crisp, engineer-to-engineer AWS Builder Center project article highlighting the Palwal 38m stale vs 15m fresh ping demo, the cedarpy 4.12.2 @id mapping discovery, the 3-ARN Bedrock Global CRIS IAM fix, and our $0.00/mo idle cost model.
```

### Prompt C — Pre-Submit Audit & Security Check
```
Audit the entire repo for: (1) zero hardcoded AWS keys or .env files tracked by git, (2) zero reserved/provisioned Lambda concurrency in CDK, (3) 100% passing pytest + frontend build, (4) explicit AI coding tools disclosure in README.md, (5) all git commit timestamps inside Dec 17-20, 2026. Report findings with exact file paths and line numbers.
```
