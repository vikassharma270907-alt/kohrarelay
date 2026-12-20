# KohraRelay — Complete Research, Winner Forensics & Technical Audit

## 1. Winter Hacks 2026 Overview & Rules (`wemakedevs.org/aws/winter`)

| Parameter | Official Specification | Operational Nuance |
|-----------|------------------------|--------------------|
| **Tour Stop** | Stop 3 of 6 — Bharat Builds Tour (WeMakeDevs × AWS Builder Center) | 24,854+ registrations on live event page |
| **Window** | Thu Dec 17, 2026 (8:00 AM IST) – Sun Dec 20, 2026 (Midnight IST) | Hard cutoff; zero extensions |
| **Eligibility** | University students in India, age 18+, solo or teams of 1–4 | Individual registration required per teammate |
| **Verification** | Mandatory SheerID check on AWS Builder Center | Rule tension: general entry allows before/after submit; Fast-Track terms require verified before entering (open ticket accepted for submit) |
| **Prizes** | ₹10 lakh in AWS credits: 1st = `$3,000`; 2nd–8th = `$1,000` each | Participation certificate for every valid submission |
| **Amazon Fast-Track** | Up to 10 students skip screening (6-mo intern or FTE) | Strictly **2027 (final-year)** and **2028 (pre-final-year)**; shortlisted separately from prizes |
| **AWS Requirement** | AWS cloud services, AWS open-source tools, or both | **Must visibly show AWS working in demo video** |
| **AI Coding Tools** | Explicitly permitted (Claude Code, Kiro, Codex, Antigravity, etc.) | **Mandatory disclosure** of every tool used |
| **Git Hygiene** | Work must begin after Dec 17, 8:00 AM IST | Commit history inconsistent with Dec 17–20 disqualifies the entire team |
| **Deliverables** | (1) Public GitHub repo, (2) YouTube demo (`<3:00`), (3) Short writeup | No live Q&A; unshown features receive zero credit |

---

## 2. Empirical 30-Point Judging Rubric & Evaluator Profile

While the Winter Hacks overview lists five qualitative criteria without numeric weights, **two independent participant-disclosed scorecards** — a *First Commit* Ship It Reddit post (25/30) and *RE-EARTH*'s Oct 14, 2026 GitHub README (29/30) — report the exact same 30-point split:

- **AWS Usage:** `10 / 30` (`33.3%`)
- **Idea & Impact:** `8 / 30` (`26.7%`) — *Top 2 criteria = 60% of total marks!*
- **Execution:** `4 / 30` (`13.3%`) — *"One feature that runs beats five that almost do."*
- **Design & Usability:** `4 / 30` (`13.3%`) — *"Would someone who isn't on your team know what to do with it?"*
- **Demo Video:** `4 / 30` (`13.3%`) — *"Strictly under 3 minutes, tested signed-out."*

Across **900+ Environmental Hacks submissions**, Lambda (`~600`), DynamoDB (`400+`), API Gateway (`400+`), and S3 (`400+`) formed the baseline stack, while **Amazon Bedrock (`330+`)** and **Strands Agents SDK (`100+`)** signaled advanced agentic differentiation.

Judges across Bharat Builds stops include **Amazon SDEs & Senior Applied Scientists** (Sanket Dedhia, Hannah Kwon, Saurabh Sharma), **AWS Solutions Architects** (Manisha J Choudhary), and senior engineers from Apple, Adobe, Oracle, Uber, RedHat, and Qualcomm.

---

## 3. Forensic Teardown of All 14 Past Winners & Runners-Up

### Stop 2: Environmental Hacks (`wemakedevs.org/aws/env/projects` — 9,141 registered, 900+ projects)

| Project & Team | Award | Core Decision / Hard Problem | AWS Stack | Differentiating Pattern |
|----------------|-------|------------------------------|-----------|-----------------------|
| **The Vayu Project** (Harsh Kumar, solo) | Air Track Winner (₹2L + $2k) | Binary call (`walk` or `stay in`) citing monitor name, distance, reading age | CloudFront, Lambda, DynamoDB, Bedrock (Nova Micro + Guardrail), Polly Kajal | Deterministic rules decide; LLM only rewords verified numbers; zero-login Diwali replay |
| **WristHeat** (Team Sher, 4) | Heat & Water Winner (₹2L + $2k) | Per-wearer heat strain (`GREEN/AMBER/RED`) via ECTemp Kalman filter | API GW, Lambda py3.12 arm64, DynamoDB TTL, Step Functions `waitForTaskToken` (90s), EventBridge, SNS, Polly, Bedrock, CDK (`ap-south-1`) | Pure-Python core (zero AWS imports, golden tests); honest `SIMULATED/REPLAY/LIVE` tags; labeled fallback |
| **JunkSnap** (Team OpenCode, 3) | Waste & Energy Winner (₹2L + $2k) | Photo → privacy blur → AI verify → deduplicated map → civic letter | EKS Auto Mode, CloudFront+ALB, Private S3 (KMS), Rekognition, Bedrock (Nova Lite judge), DynamoDB conditional writes | 121 Jodhpur field reports + 224-photo ablation (0.929 acc, ~$0.17/1k); candid missing ward map |
| **Dhuaan** (solo per repo) | Runner-Up ($1k) | Hourly smoke forecast across 2,316 villages/schools with p10–p90 band | EventBridge Scheduler → Step Functions → Lambda → S3, Strands Agents (7 read-only tools) | Physical transport math + `"5/5 numbers verified"` + openly reported negative backtest R² (`−5.57`) |
| **Teesri Shikayat** (Aryan Gorde, solo) | Runner-Up ($1k) | 3 homes within 250 m / 72 h dirty tap water tripwire on Telegram Hindi voice | Python CDK (`ap-south-1`), S3, Transcribe `hi-IN`, DynamoDB Streams + Pipe, Step Functions, Polly Kajal, Cedar, CloudTrail | Pure-code tripwire, 66 pytest/moto CI tests, explicit Claude Code disclosure |
| **Quench** (Team REAPER, solo) | Runner-Up ($1k) | 20L jar/cup depletion control room with runner dispatch | AWS SAM, Step Functions `waitForTaskToken` (3m reassign), zero-login HI/EN mobile UI | 20-evening simulation (55m → 4m dry time); disclosed `$0.71` bill bug (28k transitions/day) |
| **ClearSky** (Team Atherion, 4) | Runner-Up ($1k) | Hindi WhatsApp voice note → straw-baler booking before sowing | Serverless AWS voice-first WhatsApp backend | Field insight: *"The fire starts at 5 pm. The satellite left at 1:30."* |

**Notable Top Blog Winners (AirPods) & Non-Winners:**
- **SuryaSaathi** (IoT Core, Step Functions, 119 commits): *"Design for the day nothing happens."*
- **FloodFlow** (Bedrock Converse + server-owned fallback): Never shows unvalidated LLM output.
- **Chhaon** (Self-deleting EventBridge Scheduler + Strands `@tool`): Hindi crew break announcements.
- **SmokeGuard** (56 Delhi-NCR monitors): Explicit *"Fire source freshness"* badges.
- **RE-EARTH** (`29/30` self-published scorecard, `10/10` AWS Usage, `3/4` Video): Failed to place top 7 despite exemplary `$0.00/mo` idle + Cedar fail-closed stack — proving **demo video polish is decisive**.
- **VACHAN**: Zero-login Amplify + CDK + keyless GitHub Actions OIDC CI/CD.

### Stop 1: First Commit (13,667 participants, 4,270 teams, 1,180 projects)
- **Suraksha** (1st Place & Ship It, ₹2L + $3k): Quiet-by-design elder care, Cedar templates gating every tool call, Step Functions `waitForTaskToken` + `States.ALL` failsafe, explicit `llm_unavailable` rule; documented fresh-account traps (concurrency = 10, Nova 2 Lite inference-profile IAM, SFN circular dependency).
- **Beacon Night Shift** (2nd Place & Build It, solo, ₹1.5L + $2k): Bounded autonomy "Sleep Contract", Strands + Step Functions fix-and-verify, clean-slate testing caught 2 environment bugs.
- **CampusEvac** (3rd Place & Best UI, ₹1L + $1k): Zero-server real-time 2-player sync via **AWS AppSync Events** (12 updates/sec) + DynamoDB 7-day TTL.
- **Runners-Up ($1k each)**: *Magpie*, *FreshTrace*, *Expressive Captions*, *Factcade* (solo).

> **Key Solo-Builder Takeaway:** At least **5 of 14** official top-7 finishers across Stops 1 & 2 (6 counting *Dhuaan*) were solo builds — proving sharp scoping beats headcount.

---

## 4. Live Winter Hacks Competitive Landscape (Dec 20, 2026)

- **Crowded Lane (`Blanket Run` / winter relief — 8+ public entries):** GitHub (`ATHARV-MALWADKAR/blanket-run`, `Anirudh-180707/BlanketRun`, `suma-1506/blanket-run`) + Dec 20 YouTube demos (`Janagiram's Blanket Run`, `Raahat`, `WarmLink`, `Sardi Saathi`, `KambalConnect`).
- **Other Public `winter-hacks` GitHub Repos:** `Harshdeep-Singh2004/Sanjh` (commute safety, SFN `waitForTaskToken`), `souvikDevloper/chaar-minute` (CPR neighbor dispatch + Cedar + Nova 2 Sonic), `Menyy1126/ShramShield`, `Golixco/WarmthRun`, `Destroyer-CY/WinterShield-AI` (no AWS listed).
- **Emerging Fog Competitors (Dec 20 YouTube):** `FogGuard` (Indian Railways fog on Lambda/DynamoDB/Amplify/SAM), `DrishtiRoute` (winter driving ECMWF IFS), `FogRoute` (NH19 freight dispatch).
- **KohraRelay's Decisive Moat:** Pure-Python probabilistic CDF + **freshness-locked hysteresis (`RED held` at Palwal 38m stale)** + **fail-closed `cedarpy 4.12.2`** + **Strands Agents Nova 2 Lite 3-tier cascade** + **Polly Neural Kajal EN/HI** + **Step Functions `waitForTaskToken` + AppSync Events Family Relay**.

---

## 5. Idea Selection Matrix

| Candidate | Rubric Fit | Hard Algorithmic Problem | Crowding | 8.5h Feasibility | Amazon SDE Signal |
|-----------|------------|--------------------------|----------|------------------|-------------------|
| **KohraRelay (Fog Mode Upgraded)** | **10/10** | High (CDF + staleness + hysteresis) | Low–Emerging (deep moat) | **High** | **Elite** |
| Blanket Run | 7/10 | Medium (optimistic locking) | **High (8+)** | High | Medium |
| Shaadi Seating Solver | 8/10 | High (CSP) | Low | Medium | High |
| Andaaz Se (Dadi's Recipe) | 8/10 | High (video/audio align) | Low | **Low** | Medium-High |
| Clear Air Window | 7/10 | Medium (spatial weighting) | Low | High | Medium (near *Vayu*) |
| Secret Santa, Sorted | 6/10 | Medium (derangement graph) | Low | High | Low-Medium |

---

## 6. Audited 500-Run Serverless Cost Model (`ap-south-1`)

| AWS Service (`ap-south-1`) | 500-Run Volume | Free Tier / Credit Rule | Audited Cost (USD) |
|----------------------------|----------------|-------------------------|--------------------|
| AWS Lambda (ARM64, 512 MB) | 25k invokes × 0.5 s = 6,250 GB-s | 1M req + 400k GB-s/mo free | `$0.00` |
| EventBridge Scheduler & Amplify | 5k checks + static SPA (<15 GB) | 14M invokes + 15 GB/mo free | `$0.00` |
| AWS Step Functions Standard | 5,000 transitions (500 × 10) | 4k free; 1k @ `$0.025/1k` | `$0.025` |
| API GW v2 + AppSync + DDB + S3 + SNS | 25k HTTP, 10k WS, 15k WRU / 50k RRU, 50 MB | Covered by always-free / credits | `~$0.077` |
| Amazon Polly Neural (`Kajal`, EN + HI) | 500 × 520 chars = 260,000 chars | `$16/1M`; `$0.00` in 1M free tier | `$0.00` net / **`$4.16` gross** |
| Amazon Bedrock (Strands Agent) | 500 × (2.5k in / 700 out) | Against `$200` new-account credits | `$0.159` (Lite 1.0) / `$1.25` (2 Lite ceiling) |
| **Total 500-Run Spend** | **Idle: `$0.00/month`** | **Max `2.76%` of `$200` pool** | **`$0.26` net (1.0) / `$1.35` net (2) / `$5.51` gross** |
