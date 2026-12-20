# KohraRelay — Winter Hacks 2026 Submission Pack

## 1. Ready-to-Paste Submission Writeup (`wemakedevs.org/aws/winter/submit`)

### Problem & Winter User
Every December across North India's Indo-Gangetic rail corridors, dense radiation fog causes cascading delays and cancellations—including Delhi visibility falling to **600 m at Safdarjung** (1,000 m at Palam) with IMD yellow alerts on December 17, 2026. Students heading home and elderly parents taking **two connecting trains** (`Bhopal → New Delhi (NDLS) → Dehradun`) face an urgent 2:00 AM decision over patchy mobile signal: *Will I miss my connection? When should I switch to a backup train or overnight Volvo bus? Who needs to adjust my station pickup?* Standard trackers only display a single stale delay.

### Hard Problem Solved
**KohraRelay** turns stale train updates and live **Open-Meteo** hourly corridor weather into one calm decision (`GREEN`, `AMBER`, or `RED`) using a pure-Python deterministic risk engine (`import math` only, zero AWS/LLM imports):
- **IMD Fog Severity**: Visibility bands blended with dew-point depression, calm wind persistence, and WMO fog codes `45/48`.
- **Stale-Telemetry Transfer Risk**: Inflates arrival variance as ping age grows (`σ_stale = √(6² + 1.8a)`), scales NDLS transfer time by mobility (`1.5×` elderly), and computes exact analytical `P(miss)` via `math.erf`.
- **Freshness-Locked Asymmetric Hysteresis**: Prevents false-clear flapping. At **Palwal (Step 4)**, a 38-min stale optimistic ping drops point risk to `26.42%`, yet `p10` downside margin stays **`-10.4 min`**. KohraRelay holds `RED` until a fresh `≤20 min` ping confirms recovery (`RED → AMBER`). *(Disclosure: IMD visibility bands are standard; the `0.28 min/km` fog penalty, staleness variance, and hysteresis thresholds are calibrated engineering heuristics, not an official Indian Railways formula.)*

### Where AWS Fits (`ap-south-1` — Mumbai, `$0.00/mo` idle)
12 serverless AWS cloud services provisioned from one AWS CDK v2 TypeScript stack:
- **AWS Amplify Hosting** (zero-login React/Vite SPA)
- **API Gateway HTTP API v2** (9 routes + default-stage throttling `10 req/s`, burst `20`)
- **AWS Lambda (Python 3.12 ARM64)** (no reserved concurrency for fresh-account safety)
- **Amazon DynamoDB** (single-table `PAY_PER_REQUEST`, 7-day TTL, `GSI1` poller, conditional rescue lock)
- **AWS Step Functions Standard** (5-state `waitForTaskToken` flow, 90s demo timeout, explicit `resultPath`, `States.Timeout` & `States.ALL` failsafe)
- **Amazon EventBridge Scheduler** (15-min `GSI1` poller)
- **Amazon Bedrock** (Global CRIS `global.amazon.nova-2-lite-v1:0` → APAC `apac.amazon.nova-lite-v1:0` → explicit `deterministic_fallback_bedrock_unavailable`)
- **Strands Agents SDK** (non-streaming `BedrockModel`, Cedar-gated `@tool` ranker)
- **AWS Cedar (`cedarpy 4.12.2`)** (6 `@id`-annotated fail-closed Rust policies on concrete `Trip` entity records)
- **Amazon Polly Neural (`Kajal`, `en-IN` & `hi-IN`)** + **Private Amazon S3 Vault** (15-min presigned URLs)
- **AWS AppSync Events** (managed WebSockets with `ka` 60s watchdog) + **Amazon SNS** + **CloudWatch Ops Dashboard** (5 widgets)

### Honest Limits & Data Provenance
Because open real-time IRCTC PNR APIs are unavailable, rail delay pings use explicitly labeled `REPLAY_DEC17` and `SIMULATED_PING` fixtures paired with live keyless Open-Meteo weather (`LIVE_WEATHER`). Onward train/bus alternates are sample fixtures. Whenever Bedrock is unavailable, KohraRelay displays the exact badge `deterministic_fallback_bedrock_unavailable` rather than disguising a template as AI output.

### AI Coding Tools Used (Mandatory Disclosure)
- **Antigravity (Google DeepMind — Gemini Helium)** for code implementation, CDK v2 stack authoring, `cedarpy 4.12.2` verification, pytest suite execution, React/Vite UI build, and documentation.
- *(Add any other tools used before submitting, e.g., Claude Code, Kiro, Cursor, Codex.)*

---

## 2. High-Impact 2:50 YouTube Demo Video Script

| Time | On-Screen Visual | Spoken Narrative | Rubric Target |
|------|------------------|------------------|---------------|
| **0:00–0:25** | Title → Dec 17 Delhi 600 m fog context → Live Amplify URL (zero login) | "Dense winter fog cut Delhi visibility to 600 meters on Dec 17 and disrupted Indian Railways. Trackers only show stale delays—they don't tell you if you'll miss your connection or warn your family. Meet KohraRelay, live on AWS in Mumbai." | Idea & Impact (8) + Design (4) |
| **0:25–1:05** | Click **"Replay Dec 17 Fog Night"** → step `GWL (GREEN)` → `AGC (AMBER)` → `MTJ (RED, 93.74%)` → `PWL (38m stale RED held)` → click **"Test Fresh Ping (15m)"** (`RED → AMBER`) | "Pure-Python IMD fog math and stale-telemetry variance drive our risk. On Palwal, even when a 38-minute-stale optimistic ping drops point risk to 26%, p10 downside stays at −10.4 minutes—so our freshness lock holds RED. Watch the 15-minute fresh ping cleanly step down RED to AMBER." | Execution (4) + Fast-Track Depth |
| **1:05–1:40** | Rescue Card (`plan_source` badge) → play 4s Hindi Polly Kajal audio → click Cedar probes (`cancel_ticket → DENY`, `share_pnr_details → DENY in GREEN`, `escalate_family_relay → ALLOW`) | "On RED, a Cedar-gated Strands Agent on Bedrock Nova 2 Lite ranks backup trains and overnight Volvo buses, while Polly Kajal voices a bilingual brief via private S3 presigned URLs. Watch Rust Cedar fail closed in code—blocking autonomous ticket cancellation instead of trusting prompts." | AWS Usage (10) + Safety |
| **1:40–2:15** | Split-screen Passenger + Family Console → 90s countdown expires (speed-ramp dead seconds with timestamp visible) → Family flashes red → click **"Family Acknowledge"** | "If mobile signal drops on the train, Step Functions catches the `waitForTaskToken` timeout and pushes live pickup instructions over AppSync Events WebSockets and SNS to the Family Console. One tap calls `SendTaskSuccess` and closes the loop." | Execution (4) + Design (4) |
| **2:15–2:45** | Live Mumbai AWS Console (`ap-south-1`): Step Functions Graph View (caught timeout + succeeded path) → DynamoDB TTL & `AUDIT#` rows → Private S3 MP3s → CloudWatch 5-widget dashboard | "Here is our live Mumbai AWS account deployed from one CDK stack: the Step Functions escalation graph with the caught timeout, DynamoDB single-table records with 7-day TTL, private S3 audio vault, and CloudWatch Ops—at `$0.00/month` idle." | Mandatory AWS Video Proof |
| **2:45–2:50** | Honest Limits & Public GitHub Repo slide | "Limits: live IRCTC PNR APIs aren't public, so rail pings use labeled Dec 17 replay and simulator modes paired with live Open-Meteo fog feeds. Built with AWS CDK, Strands, and Cedar." | Engineering Honesty |

---

## 3. Compressed 8.5-Hour Sprint Playbook (3:05 PM – 11:30 PM IST)

| Window (IST) | Milestone | Hard Exit Gate |
|--------------|-----------|----------------|
| **3:05–3:25 PM** (20m) | Verify SheerID (or open ticket), create public GitHub repo `kohrarelay`, `cdk bootstrap aws://<ACCT>/ap-south-1` | Fresh repo initialized on Dec 20; CDK bootstrap green |
| **3:25–4:35 PM** (70m) | Gate 1: Pure core + Cedar + Fixtures + Tests (**already done & 50/50 green!**) | `pytest` 50/50 pass locally |
| **4:35–6:30 PM** (115m) | Gate 2 & 3: Bundle ARM64 wheels, `cdk deploy`, confirm SNS email, run `smoke_live.py` | Real SFN execution + S3 MP3s + `SendTaskSuccess` green |
| **6:30–8:30 PM** (120m) | Gate 4: Set `frontend/.env.production`, deploy to AWS Amplify Hosting, test incognito | Live HTTPS URL passes full replay + audio + Cedar + 90s relay |
| **8:30–9:30 PM** (60m) | CloudWatch Ops screenshot, final README polish, incognito clean-slate check | Zero console errors; zero secrets committed |
| **9:30–10:50 PM** (80m) | Record & edit crisp **2:50** YouTube demo, upload (Public/Unlisted), verify signed-out | Video plays signed-out, `<3:00`, shows AWS Console |
| **10:50–11:30 PM** (40m) | Submit early at `wemakedevs.org/aws/winter/submit` | Confirmation received ≥30m before Midnight IST |

> **7:30 PM IST Hard Scope Cut-Line:** Cut the optional EventBridge Scheduler poller and custom trip form first — fiercely protect the **Dec 17 Replay + Palwal fresh-ping toggle + Step Functions 90s escalation + AppSync Family Console + Cedar probe + Polly Kajal audio + AWS Console walkthrough**.

---

## 4. Final 5-Minute Pre-Submission Checklist

- [ ] Every teammate has an individual WeMakeDevs registration + verified (or open-ticket) SheerID profile on AWS Builder Center (with photo & bio).
- [ ] GitHub repo is **public**, has architecture diagram & honest limits in `README.md`, **zero `.env`/secrets**, and **all commit timestamps within Dec 17–20, 2026**.
- [ ] Live Amplify URL loads in a **signed-out incognito browser** with zero signup wall.
- [ ] YouTube demo is **strictly `<3:00`**, Public or Unlisted, plays cleanly **signed-out**, and visibly shows live AWS Console execution.
- [ ] Writeup explicitly lists **every AI coding tool used** and is submitted once per team at `wemakedevs.org/aws/winter/submit` before Midnight IST.
