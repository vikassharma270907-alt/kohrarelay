# KohraRelay — Winter Hacks 2026 Final Submission Pack

> **Live App (Zero Login):** https://main.d63d1fshq3nyp.amplifyapp.com  
> **Live API (`ap-south-1`):** `https://2b1t6y82pf.execute-api.ap-south-1.amazonaws.com`  
> **Public GitHub Repo:** https://github.com/vikassharma270907-alt/kohrarelay  
> **Submission Portal:** https://www.wemakedevs.org/aws/winter/submit (hard cutoff: **Midnight IST, Dec 20, 2026**)

---

## 1. Ready-to-Paste Submission Writeup (`wemakedevs.org/aws/winter/submit`)

### Problem & Winter User
Every December across North India's Indo-Gangetic rail corridors, dense radiation fog causes cascading delays and cancellations—including Delhi visibility falling to **600 m at Safdarjung** (1,000 m at Palam) with IMD yellow alerts on December 17, 2026. Students heading home and elderly parents taking **two connecting trains** (`Bhopal → New Delhi (NDLS) → Dehradun` or `Kanpur Central → NDLS → Ambala Cantt`) face an urgent 2:00 AM decision over patchy mobile signal: *Will I miss my connection? When should I switch to an alternate train or overnight Volvo bus? Who needs to adjust my station pickup?* Standard trackers only display a single stale delay.

### Hard Problem Solved
**KohraRelay** turns stale train updates and live **Open-Meteo** hourly corridor weather into one calm decision (`GREEN`, `AMBER`, or `RED`) using a pure-Python deterministic risk engine (`import math` only, zero AWS/LLM imports):
- **IMD Fog Severity**: Visibility bands blended with dew-point depression, calm wind persistence, and WMO fog codes `45/48`.
- **Stale-Telemetry Transfer Risk + FogPASS**: Inflates arrival variance as ping age grows (`σ_stale = √(6² + 1.8a)`), models FogPASS degradation (`75 → 60 kmph`, `1.25×` delay penalty), scales hub transfer time by mobility (`1.0×`–`1.65×`), and computes exact analytical `P(miss)` via `math.erf`.
- **Freshness-Locked Asymmetric Hysteresis**: Prevents false-clear flapping. At **Palwal (Step 4)** on `BPL→NDLS→DDN`, a 38-min stale optimistic ping drops point risk to `26.42%`, yet `p10` downside margin stays **`−10.4 min`**. KohraRelay holds `RED` until a fresh `≤20 min` ping confirms recovery (`RED → AMBER`).
- **Validated 30-Case Deterministic Backtest (`EVALUATION.md`)**: Cuts false-clear rate from **`81.2%` (Naive Point Tracker)** to **`18.8%` (KohraRelay `RED`)**, improves **Brier score `0.4333 → 0.1832`**, maintains **`100%` precision (`0%` false alarms)**, and documents **3 honest misses** (`BPL-15` edge cutoff, `BPL-16` >4h GPS blackout, `CNB-14` clear-sky diversion).
- **Actionable Rescue UX**: 4×4 Counterfactual Matrix (mobility × layover), **IRCTC Rule 13(3) TDR** calculator + 1-tap copyable filing memo, Delhi-NCR **Metro (fog-immune) vs. Cab (fog-penalized)** cross-station transfer calculator (`DLI`, `ISBT Kashmere Gate`, `NZM`), bounded **Fog-Watch Sleep Contract** driving Cedar rules live, local zero-API **SVG QR handoff** (`?role=family&trip=`), and a **Simulated Expired Link (`+45m`)** bilingual **`EXPIRED / समाप्त`** banner.

### Where AWS Fits (`ap-south-1` — Mumbai, `$0.00/mo` idle)
12 serverless AWS cloud services provisioned from one AWS CDK v2 TypeScript stack (`KohraRelayStack`):
- **AWS Amplify Hosting** (zero-login React/Vite SPA, live HTTPS, POSIX-bundled assets)
- **API Gateway HTTP API v2** (**10 routes** + default-stage throttling `10 req/s`, burst `20`)
- **AWS Lambda (Python 3.12 ARM64)** (`69 MB` bundle with prebuilt `cedarpy 4.12.2` Rust wheel; zero reserved concurrency for fresh-account safety)
- **Amazon DynamoDB** (`KohraRelayTable`: single-table `PAY_PER_REQUEST`, 7-day TTL, `GSI1` poller, conditional rescue lock, durable `FAILSAFE` status/audit writes)
- **AWS Step Functions Standard** (`KohraRelayRescueStateMachine`: 5-state `waitForTaskToken` flow, 90s demo timeout, explicit `resultPath`, `CedarDeniedError` short-circuit before `States.Timeout` & `States.ALL`, durable `FAILSAFE` status/audit writes)
- **Amazon EventBridge Scheduler** (15-min `GSI1` poller)
- **Amazon Bedrock** (Global CRIS `global.amazon.nova-2-lite-v1:0` → APAC `apac.amazon.nova-lite-v1:0` → transparent `deterministic_fallback_bedrock_unavailable`)
- **Strands Agents SDK** (non-streaming `BedrockModel`, Cedar-gated `@tool` ranker, programmatic **`verify_plan_numbers`**, per-run FinOps telemetry & trace strip)
- **AWS Cedar (`cedarpy 4.12.2`)** (6 `@id`-annotated fail-closed Rust policies on concrete `Trip` entity records + live **19-case matrix**: `7 ALLOW / 12 DENY`)
- **Amazon Polly Neural (`Kajal`, `en-IN` & `hi-IN`)** + **Private Amazon S3 Vault** (regional `s3.ap-south-1` SigV4 15-min presigned MP3 URLs, 7-day lifecycle, `polly_chars=380` receipt)
- **AWS AppSync Events** (managed WebSockets, **IAM-signed publish / `API_KEY` subscribe-only** — anon publish rejected `HTTP 401`, `ka` 60s watchdog) + **Amazon SNS** + **CloudWatch `KohraRelay-Ops` Dashboard** (5 widgets)

### Honest Limits & Data Provenance
Because open real-time IRCTC PNR APIs are unavailable, rail delay pings use explicitly labeled `REPLAY_DEC17`, `REPLAY_CNB-NDLS-UMB`, and `SIMULATED_PING` fixtures paired with live keyless Open-Meteo weather (`LIVE_WEATHER`). IMD visibility bands are standard; the `0.28 min/km` fog penalty, staleness variance, hysteresis thresholds, and Delhi-NCR Metro-vs-Cab estimates are calibrated engineering heuristics, not official Indian Railways or DMRC formulas. On this fresh AWS account, Bedrock Converse in `ap-south-1` returns `ValidationException: Operation not allowed` (`authorizationStatus: NOT_AUTHORIZED`, while sibling regions report `AccessDeniedException: Your account is currently being verified. Verification normally takes less than 2 hours`; `us-west-2` and `us-east-2` each succeeded once before flipping back to `Operation not allowed`). Rather than flapping cross-region or disguising a template as LLM output, KohraRelay stays pinned to `ap-south-1` and faithfully surfaces `deterministic_fallback_bedrock_unavailable` + the exact error + `21/21 facts verified` + `$0.00` cost receipt.

### AI Coding Tools Used (Mandatory Disclosure)
- **Antigravity (Google DeepMind — Gemini Helium)** for architecture audit, feature implementation, CDK v2 stack authoring, `cedarpy 4.12.2` / ARM64 bundling, live `ap-south-1` deployment & debugging, automated verification (`53/53` pytest, `9/9` cloud smoke, signed-out browser QA), and documentation.
- *(Add any other AI coding tool you used personally, e.g., Claude Code, Kiro, Cursor, or Codex.)*

---

## 2. Exact 2:50 YouTube Demo Video Script (Public or Unlisted, Strictly `<3:00`)

> **Before recording:** Open `https://main.d63d1fshq3nyp.amplifyapp.com` in a **signed-out incognito window** (100% zoom, clean tabs). In the `2:30–2:50` AWS Console beat, **blur/crop/hide your 12-digit AWS account ID** in the top-right corner!

| Time | Exact On-Screen Action | Spoken Narrative |
|------|------------------------|------------------|
| **0:00–0:20** | Open `https://main.d63d1fshq3nyp.amplifyapp.com` (zero login). Briefly highlight hero & two corridor options. | "Dense winter fog cut Delhi visibility to 600 meters on Dec 17 and disrupted Indian Railways. Trackers only show stale delays—they don't tell you if you'll miss your connection or warn your family. Meet KohraRelay, live on AWS in Mumbai with zero login." |
| **0:20–0:55** | Click **`Replay Bhopal → NDLS → Dehradun`**. Step `GWL (GREEN)` → `AGC (AMBER)` → `MTJ (RED, 93.7%)` → `PWL (38m stale RED HELD)`. Point at Naive vs. Freshness Lock diff, then click **`Test Fresh Ping (15m)`** (`RED → AMBER`). | "Pure-Python IMD fog math and stale-telemetry variance drive every decision. At Palwal, a 38-minute-stale optimistic ping drops raw risk to 26%, yet p10 downside stays at −10.4 minutes—so our freshness lock holds RED. Watch a fresh 15-minute ping cleanly step RED down to AMBER." |
| **0:55–1:12** | Scroll briefly to Counterfactual 4×4 + IRCTC Rule 13(3) TDR; click **`Copy TDR Filing Memo`**. Mention `81.2% → 18.8%` false-clear backtest. | "Across a 30-case deterministic backtest, KohraRelay cuts false clears from 81.2% to 18.8%—and logs its 3 real misses honestly. Travelers also get a 4×4 mobility-by-layover matrix and a one-tap IRCTC Rule 13(3) TDR filing memo." |
| **1:12–1:42** | Show Rescue Plan card: **`21/21 facts verified`**, honest Bedrock hold badge (`deterministic_fallback_bedrock_unavailable`), **`est. $0.00`**, Strands trace strip, **NCR Metro vs. Cab** (`+15m saved`), play 3s of **English** + 3s of **Hindi Polly Kajal MP3**. | "On RED, our Strands agent passes Rust Cedar, verifies 21 of 21 facts in code, and tracks per-run latency and cost—honestly flagging AWS's fresh-account Bedrock hold with zero fake AI. Polly Kajal voices both briefs from private S3, and Metro-vs-Cab estimates save up to 15 minutes in dense fog." |
| **1:42–2:05** | Point at **`LIVE APPSYNC WS`**, local **SVG QR code**, and **Fog-Watch Sleep Contract** bar. Click **`Simulate Expired (+45m)`** to flash **`EXPIRED / समाप्त`**, then click **`View Live State`**. | "Families scan this zero-dependency QR code for a live AppSync WebSocket relay with Hindi quick-acks—no app install. And if someone opens an old forwarded link 45 minutes late, KohraRelay refuses to lie with a stale green card." |
| **2:05–2:30** | Click **`Run Live 6-Policy Simulation Matrix`** (`19 cases · 7 ALLOW · 12 DENY · FAIL-CLOSED ✓`), then click **`Test Prompt Injection`** and **`Simulate Corrupt Policy`**. | "Instead of begging prompts, compiled Rust Cedar (`cedarpy 4.12.2`) blocks autonomous ticket cancellation, prompt injection overrides, and even corrupt policy parses—failing closed in code every time." |
| **2:30–2:50** | Switch to **AWS Console (`ap-south-1`, Account ID hidden!)**: Step Functions graph (`KohraRelayRescueStateMachine`) → DynamoDB `KohraRelayTable` (TTL + `AUDIT#`) → S3 audio vault MP3s → CloudWatch `KohraRelay-Ops` 5-widget dashboard. | "Here is our live Mumbai AWS account deployed from one CDK stack: a succeeded Step Functions `waitForTaskToken` execution, DynamoDB single-table TTL and Cedar audit logs, private S3 Polly MP3s, and our 5-widget CloudWatch Ops dashboard—at zero dollars a month idle. Links and honest limits are in our public repo." |

---

## 3. Ready-to-Paste AWS Builder Center Post-Mortem

**Title:** *Don't Let a Stale Ping Cancel a Fog Rescue: Building KohraRelay on Serverless AWS in `ap-south-1`*

### 1. What Decision It Changes
Standard railway trackers show one stale delay (`"38m late, updated 38m ago"`), leaving winter travelers and waiting families guessing at 2:00 AM whether to abandon a connecting train. **KohraRelay** turns live Open-Meteo fog telemetry and patchy train pings into one calm state (`GREEN`, `AMBER`, `RED`), powered by a pure-Python probabilistic engine (`import math` only) with **freshness-locked asymmetric hysteresis**. At Palwal (`BPL→NDLS→DDN`), even when an optimistic `38m`-stale ping lowers point risk to `26.42%`, `p10` downside stays `−10.4 min`—so KohraRelay holds `RED` until a fresh `≤20 min` ping arrives.

### 2. How It Runs on AWS (`ap-south-1`, `$0.00/mo` Idle)
One AWS CDK v2 TypeScript stack deploys 12 serverless services:
- **Amplify Hosting** (strict CSP/HSTS/`X-Frame-Options: DENY`/`no-referrer` headers) + **API Gateway HTTP API v2** (10 routes, origin-pinned CORS, `10 rps` / burst `20` throttle) + **AppSync Events** managed WebSockets (**IAM-signed publish**, `API_KEY` subscribe-only — anonymous publish rejected `HTTP 401`, `ka` 60s watchdog).
- **Lambda (Python 3.12 ARM64)** bundling the prebuilt `cedarpy 4.12.2` Rust wheel + `strands-agents 1.1.0` (`manylinux2014_aarch64`, `69 MB` total, zero reserved concurrency to respect fresh-account limit = 10).
- **DynamoDB Single-Table** (`PAY_PER_REQUEST`, 7d TTL, `GSI1` active poller, conditional `attribute_exists(PK) AND attribute_not_exists(active_rescue_id)` lock, stripped `task_token`/`sfn_execution_arn`/`family_email` on public reads) + **EventBridge Scheduler**.
- **Step Functions Standard** (`waitForTaskToken`, 90s demo timeout, explicit `resultPath`, **`CedarDeniedError` short-circuit before `States.Timeout` & `States.ALL`**, durable `FAILSAFE` status/audit row preserved in `close_rescue_incident`).
- **Strands Agents + Amazon Bedrock** (`global.amazon.nova-2-lite-v1:0` → `apac.amazon.nova-lite-v1:0` → transparent fallback) gated by **6 fail-closed AWS Cedar policies** + programmatic `verify_plan_numbers` (`21/21 facts verified`, URL blocking, canonicalized option metadata).
- **Amazon Polly Neural `Kajal`** (`en-IN` & `hi-IN`) → **Private S3 Audio Vault** (regional `s3.ap-south-1` SigV4 presigned URLs, `s3:GetObject` scoped to `audio/*`, 7d lifecycle, `polly_chars=380`) + **SNS** + **5-widget CloudWatch `KohraRelay-Ops` dashboard**.

### 3. What Fought Back & How I Caught It Live
1. **S3 `ap-south-1` Presigned URL `HTTP 400`:** `boto3.client("s3", region_name="ap-south-1")` generated URLs targeting global `s3.amazonaws.com`, returning `AuthorizationQueryParametersError (expecting us-east-1)`. Switching to `endpoint_url=https://s3.ap-south-1.amazonaws.com` with SigV4 virtual-host config fixed EN (`96 KB`, `16.06s`) and HI (`80 KB`, `13.32s`) playback to **`HTTP 206`**.
2. **Step Functions `States.ALL` Bypassing Cedar `DENY`:** An audit caught two subtle gaps: missing `states:SendTaskFailure` IAM on the wait Lambdas, and `States.ALL` catching `CedarDeniedError` and routing intentional policy denials straight into `FailsafeBroadcastAll` (and overwriting status to `CLOSED`). Catching `CedarDeniedError` first, granting `states:SendTaskFailure`, and preserving terminal statuses in `close_rescue_incident` made fail-closed enforcement truly airtight.
3. **Fresh-Account Bedrock Verification Hold:** In `ap-south-1`, both `global.amazon.nova-2-lite-v1:0` and `apac.amazon.nova-lite-v1:0` return `ValidationException: Operation not allowed` (`NOT_AUTHORIZED`), while sibling regions explicitly report `AccessDeniedException: Your account is currently being verified. Verification normally takes less than 2 hours` (and `us-west-2`/`us-east-2` each allowed one probe before flipping back). Rather than flapping cross-region or hiding a mock behind an "AI" label, KohraRelay visibly renders `deterministic_fallback_bedrock_unavailable`, the exact error, `est. $0.00`, and `21/21 facts verified`.
4. **Windows Zip Backslashes on Amplify Hosting & ARM64 Wheel Pinning:** A zip with `\` paths produced `HTTP 404` on `/assets/index-*.js` (fixed with strict POSIX forward slashes → `HTTP 200`), and strict `--only-binary=:all:` ARM64 bundling resolved `strands-agents 1.1.0` alongside `cedarpy 4.12.2` (`69 MB`).

### 4. How I Measured It & What It Still Cannot Do
- **30-Case Deterministic Backtest (`EVALUATION.md`):** Naive Point Tracker suffered an **`81.2%` false-clear rate** (`Brier 0.4333`); KohraRelay cut false clears to **`18.8%`** (`Brier 0.1832`, `100%` precision, `0%` false alarms) and published all **3 misses** honestly: `BPL-15` (edge cutoff in `AMBER`), `BPL-16` (`>4h` GPS blackout), and `CNB-14` (clear-sky track diversion).
- **Live Verification:** `53/53` pytest · `9/9` cloud smoke (`smoke_live.py`) · isolated signed-out browser QA (`19-case Cedar matrix: 7 ALLOW / 12 DENY`, IAM-signed AppSync publish rejecting anon `API_KEY` with HTTP `401`, CSP/HSTS headers, zero CORS/4xx/5xx errors).
- **Honest Limits:** Public real-time IRCTC PNR APIs are unavailable, so rail pings use labeled replay/simulation fixtures paired with live Open-Meteo weather; delay/transfer/Metro-vs-Cab constants are calibrated heuristics rather than official Indian Railways or DMRC standards.

---

## 4. Direct `ap-south-1` AWS Console Deep-Links (For `2:30–2:50` Demo Shot)

- **Step Functions (`KohraRelayRescueStateMachine`):** `https://ap-south-1.console.aws.amazon.com/states/home?region=ap-south-1#/statemachines`
- **DynamoDB (`KohraRelayTable`):** `https://ap-south-1.console.aws.amazon.com/dynamodbv2/home?region=ap-south-1#tables`
- **Private S3 Audio Vault:** `https://ap-south-1.console.aws.amazon.com/s3/buckets/kohrarelaystack-kohrarelayaudiovaultd4e98c23-ys7riuwlzegz?region=ap-south-1&tab=objects`
- **CloudWatch `KohraRelay-Ops` (5 widgets):** `https://ap-south-1.console.aws.amazon.com/cloudwatch/home?region=ap-south-1#dashboards:name=KohraRelay-Ops`
- **AWS Amplify Hosting (`kohrarelay`):** `https://ap-south-1.console.aws.amazon.com/amplify/apps/d63d1fshq3nyp/branches/main`

*(Remember to crop/hide the top-right AWS Account ID menu before recording!)*

---

## 5. Final 3-Minute Pre-Submit Checklist
- [ ] **SheerID student verification** confirmed on AWS Builder Center (photo + bio completed).
- [ ] **YouTube demo** uploaded (Public or Unlisted), duration **`< 3:00`**, verified playing in a **signed-out incognito window**, visibly showing live `ap-south-1` AWS Console.
- [ ] **Public GitHub repo** (`https://github.com/vikassharma270907-alt/kohrarelay`): confirmed `PUBLIC`, zero secrets, MIT `LICENSE`, latest commits dated Dec 20, 2026.
- [ ] **Live Amplify URL** (`https://main.d63d1fshq3nyp.amplifyapp.com`): verified zero-login in incognito.
- [ ] **Optional bonus:** AWS Builder Center article published & linked in the submission form.
- [ ] **AI coding tools disclosed** & submitted once per team at `https://www.wemakedevs.org/aws/winter/submit` before Midnight IST.
