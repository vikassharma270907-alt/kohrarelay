# KohraRelay — Reconciled Engineering Blueprint (OCR-Clean & Audit-Fixed)

This blueprint merges the **WeMakeDevs AWS Winter Hacks 2026 Strategic Blueprint** with the **10-point Forensic Audit**, resolving every OCR artifact, IAM gap, rounding discrepancy, and Cedar entity mismatch.

## 1. System Modules & Exact Contracts

| Path | Layer | Verified Contract |
|------|-------|-------------------|
| `backend/src/kohrarelay/risk_engine.py` | Pure Core | Only `import math`. Exact 3 functions: `compute_fog_severity`, `compute_connection_risk`, `evaluate_hysteresis_state`. |
| `backend/src/kohrarelay/weather_client.py` | Weather Adapter | Keyless Open-Meteo `hourly=visibility,temperature_2m,dew_point_2m,wind_speed_10m,weather_code&timezone=Asia/Kolkata&forecast_days=1`, `timeout=4.0`, graceful `WEATHER_FALLBACK`. |
| `backend/policies/kohrarelay.cedar` | AWS Cedar | 6 `@id`-annotated policies including `permit-pnr-share-active-trip` so `forbid-pnr-share-in-green-quiet-mode` surfaces cleanly in diagnostics. |
| `backend/src/kohrarelay/policy_guard.py` | Security Gate | `cedarpy>=4.12.2`, `PolicySet.from_str`, concrete `Trip` entity record, sequential `policy0..policyN` → `@id` mapper, fail-closed `FAIL_CLOSED_POLICY_ERROR`. |
| `backend/src/kohrarelay/rescue_agent.py` | Agentic AI | `strands-agents` (`BedrockModel(streaming=False)`, `Agent(callback_handler=None)`, Cedar-gated `@tool`). Cascade: `global.amazon.nova-2-lite-v1:0` → `apac.amazon.nova-lite-v1:0` → `deterministic_fallback_bedrock_unavailable`. |
| `backend/src/kohrarelay/voice_brief.py` | Voice & Vault | Polly Neural `Kajal` (`en-IN` & `hi-IN`) → private S3 MP3s → dynamic 15-min (`ExpiresIn=900`) presigned GET URLs. |
| `backend/src/kohrarelay/store.py` | Persistence | DynamoDB single-table `KohraRelayTable` (`PAY_PER_REQUEST`, 7-day TTL, `GSI1` active poller, `ConditionExpression="attribute_not_exists(active_rescue_id)"`). |
| `backend/src/kohrarelay/events_publisher.py` | Realtime Pub | AppSync Events HTTP `POST /event` with `x-api-key`, JSON-stringified events (max 5/batch). |
| `backend/src/kohrarelay/handlers/*.py` | Lambda ARM64 | Python 3.12 handlers for API GW v2 (9 routes), 5-state Step Functions workflow, and EventBridge Scheduler poller. |
| `infra/lib/kohrarelay-stack.ts` | AWS CDK v2 | All 12 AWS services in `ap-south-1`, 3-ARN Bedrock CRIS IAM, non-circular SFN wildcard IAM, API GW stage throttling (`10 rps`, burst `20`), 5-widget `KohraRelay-Ops` CloudWatch dashboard. |
| `frontend/src/*` | Zero-Login UI | React 18 + Vite + TypeScript + Tailwind CSS: `HomeReplay`, `TripCommand`, `RiskGaugeAndBand`, `RescuePlanCard`, `FamilyRelayConsole`, `CedarAuditDrawer`, `ArchitectureView`. |

## 2. Reconciled 10-Point Audit Changelog

1. **Sprint Runway**: Updated from 10h (`12:48 PM IST`) to compressed **8.5h (`3:05 PM – 11:30 PM IST`)** with hard **7:30 PM IST** scope cut-line.
2. **Competitive Landscape**: Corrected "0 indexed repos" claim — added Dec 20 YouTube entries (`FogGuard`, `DrishtiRoute`, `FogRoute`, plus 8+ `Blanket Run`/winter-relief entries).
3. **PDF Code & Rounding**: Reconstructed clean `risk_engine.py`; locked 4-decimal rounding of `fog["severity"]` into `compute_connection_risk(...)` (`p_miss=0.4482`).
4. **Cedar Entities & Policy 5 + `cedarpy 4.12.2` Discovery**: Added concrete `Trip` entity record, added `permit-pnr-share-active-trip`, AND discovered at runtime that `cedarpy 4.12.2` returns sequential `policy0..policy5` IDs — solved cleanly with an `@id(...)` lookup map in `policy_guard.py`.
5. **Bedrock Global CRIS 3-ARN IAM & Strands Streaming**: Added empty-region `arn:aws:bedrock:::foundation-model/amazon.nova-*` + `streaming=False` + `callback_handler=None`.
6. **Open-Meteo Hourly Visibility & IST**: Fixed query from `current=` to `hourly=` with `timezone=Asia/Kolkata`.
7. **AppSync Events CDK Outputs & `ka` Watchdog**: Exported `eventApi.httpDns`, `eventApi.realtimeDns`, `eventApi.apiKeys['Default'].attrApiKey`; enforced `host = httpDns` and `connectionTimeoutMs` watchdog.
8. **Step Functions `resultPath` & Runaway-Loop Protection**: Added explicit `resultPath` on all 5 states + catches, plus API GW `CfnStage.defaultRouteSettings` (`10 req/s`, burst `20`).
9. **Polly Bilingual Cost Audit**: Corrected `320 chars/run` (`$2.56`) to `~520 chars/run` (`~270 EN + ~250 HI` = `$4.16` gross); updated 500-run gross ceiling to **`$5.51` (2.76% of $200)** while Free-Tier net stays `$0.26` (Nova 1.0) / `$1.35` (Nova 2 Lite) and idle stays `$0.00/mo`.
10. **`cedarpy` Wheel ABI & Demo Framing**: Locked Lambda strictly to Python 3.12 ARM64 (`--platform manylinux2014_aarch64 --implementation cp --python-version 3.12 --only-binary=:all:`), and added the **"Test Fresh Ping (15m)"** button contrasting Palwal 38m stale (`RED held`) vs 15m fresh (`RED → AMBER`).
