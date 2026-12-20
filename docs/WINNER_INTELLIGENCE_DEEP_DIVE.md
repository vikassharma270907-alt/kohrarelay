# KohraRelay — Winner Intelligence Deep Dive (Net-New Forensic Findings)

> **Scope:** Net-new winner forensics, official WeMakeDevs Winter Hacks 2026 coaching signals, AWS AI Agent Global Hackathon patterns, and cross-hackathon architectural lessons **beyond** what is already in [`docs/RESEARCH_ANALYSIS.md`](RESEARCH_ANALYSIS.md) and [`README.md`](../README.md).  
> **Prepared:** Dec 20, 2026 (Hackathon Deadline Day — Midnight IST)  
> **Target Rubric (30 pts + Fast-Track):** AWS Usage `10` · Idea & Impact `8` · Execution `4` · Design & Usability `4` · Demo Video `4` · Amazon Fast-Track SDE Signal (top 10 students, 2027/2028 cohorts).

---

## 1. Verified Net-New Insights, Quotes & Fact Corrections

### 1.1 Official Winter Hacks 2026 Coaching Blueprint (Dec 17, 2026)
- **Kunal Kushwaha's Launch Walkthrough — *"Build a cold-wave alert that expires on time"*** (published Dec 17, 2026, official WeMakeDevs blog on `wemakedevs.org`):
  - **Exact Problem Frame:** *"Forwarded screenshots of weather bulletins (like an IMD cold-wave warning) in group chats often lack context—the district name might be cut off, or the expiration time is unclear, forcing people to search for the original source to see if it still applies."*
  - **4 Winning Mechanics Explicitly Modeled by the Founder:**
    1. **Strict Validity Clocks (`"Valid until 8:30 AM"`)**: Every alert carries an explicit expiry timestamp — never an immortal banner.
    2. **Clean Stale-Link / Expired-State Fallback**: Opening an old forwarded link after expiry cleanly displays *"expired"* and redirects users to active bulletins rather than lying or blanking.
    3. **Zero-Friction Bilingual Rendering (EN + HI)**: So community coordinators don't manually translate for family/parents WhatsApp groups.
    4. **Replay-Testable Serverless Lambda (`ap-south-1` Mumbai + IaC)**: Explicitly simulates *active*, *updated*, and *expired* states to prove boundary conditions.
  - **Direct KohraRelay Takeaway:** Our Dec 17 Fog Replay already proves freshness-locking, **but we are missing an explicit `"Valid Until / Expires At IST"` countdown clock on alerts and a `"Link Opened After Expiry"` / `"Freshness Lapsed"` bilingual view.** Adding that literally mirrors the Winter Hacks founder's own Day-1 blueprint.
- **Official Winter Hacks Rule Tightening (`wemakedevs.org/aws/winter`):**
  - **Signed-Out YouTube Test:** Rules explicitly mandate testing the `<3:00` YouTube link (Public or Unlisted) **in a signed-out / incognito window** — judging is 100% asynchronous with zero live Q&A.
  - **Pre-existing Code & SheerID Disqualification:** Rewriting an old project started before Dec 17, 8:00 AM IST still disqualifies the entry; falsifying SheerID enrollment causes immediate DQ + permanent WeMakeDevs ban.
  - **AWS Builder Center Community Signal:** Organizers explicitly encourage publishing an architecture write-up/blog on your verified `builder.aws.com` profile — past Bharat Builds Fast-Track shortlists (`First Commit`, `Environmental Hacks`) heavily reference Builder Center write-ups.

### 1.2 New Forensic Corrections to Existing `RESEARCH_ANALYSIS.md`
| Existing Claim | Corrected Verified Fact | Source |
|----------------|------------------------|--------|
| *Dhuaan* listed as "solo per repo" | Official Environmental Hacks winners page credits **4-person team *Jhadu uthao Parth*** (`@prashun`, `@rsagbansal`, `@vividh`, `@adarsh9798`). Repo: `github.com/VividhDesign/dhuaan`. | `wemakedevs.org` Environmental Hacks Winners |
| *RE-EARTH* framed as "lost despite official 29/30" | `github.com/kamilahmadhashmi/re-earth` displays a `29/30` scorecard table (`AWS 10/10, Idea 8/8, Execution 4/4, Design 4/4, Video 3/4`) with a judge quote praising its VisionOS UI + Cedar + S3 compliance vaults — **yet it does NOT appear among the 3 track winners or 4 runners-up** on `wemakedevs.org`. Takeaway holds even stronger: even near-perfect AWS checklists lose top-7 spots to *tighter, higher-utility, clearer-demo* products (and note the `3/4` video score). | `github.com/kamilahmadhashmi/re-earth` & `wemakedevs.org` |
| *CampusEvac* team not named | Built by **Team *3 BUILDS*** (`@abhishiv17`, `@afreenorbit`, `@imakii`). First-person evacuee + overhead smoke-clearing warden **asymmetric two-role browser loop**. | `wemakedevs.org` First Commit Winners & `builder.aws.com` |
| *Quench* author not named | Runner-up by **Team *REAPER*** (`@kavyan`). | `wemakedevs.org` Environmental Hacks Winners |

### 1.3 Net-New Cross-Hackathon Winners & Technical Patterns (Not in PDFs)
1. **Pukaar (पुकार) — Himalayan Flood Early-Warning Loop (Devpost, Indian Crisis Parallel!)**
   - **Closest architectural cousin to KohraRelay on the public web.**
   - **Stack:** Python/FastAPI + AWS SAM, EventBridge Scheduler (15m), **Strands Agents** on a *"short leash"* filling structured Hindi templates, **Bedrock Guardrails** blocking prompt-injection inside villager voice notes (via Transcribe), **Step Functions** sequential officer approval, **AppSync Events** live push, **Polly Hindi**, DynamoDB conditional writes, offline-capable React/TS PWA.
   - **Standout UX Hook We Should Borrow:** A single **one-tap Hindi confirmation button — `"मिल गया"` ("Got it")** — sent back by the recipient to close the safety loop and prove message comprehension, NOT just delivery.
   - **Source:** Devpost (`Pukaar` project pages).

2. **EcoLafaek — 1st Place Grand Prize ($16k), AWS AI Agent Global Hackathon (announced at AWS re:Invent)**
   - **Creator:** Ajito Nelson Lucio da Costa (solo, Timor-Leste — monsoon waste & urban flooding).
   - **Stack:** Flutter mobile + **Amazon Bedrock AgentCore** (`agentcore_app.run()`) + **Nova-Pro** vision + **Titan Embeddings** vector memory + Code Interpreter (`matplotlib`) + Browser primitive + Next.js public dashboard.
   - **Winning Pattern:** **Dual-loop architecture** — instant citizen capture/action on one side, transparent evidence-backed public map/audit view on the other. Judges rewarded *multi-turn autonomous tool chaining* over static single-prompt wrappers.
   - **Source:** `devpost.com` & `ecolafaek.com`.

3. **Province (3rd Place) & AgentShell (Best Strands SDK) — AWS AI Agent Global Hackathon**
   - **Province** (Anh Lam): Turned terrifying high-stakes domain work (US tax filing) into an *interactive, verified artifact* (auto-filled Form 1040 from W-2/1099) using **Bedrock + AgentCore + Strands**.
   - **AgentShell** (Ryota Kanamaru): Won *Best Strands SDK* by proving real *Model Context → Verified Action* control, not chat text.
   - **Oratio** (Chandra Teja): **Nova Sonic + AgentCore + Strands** — made conversational voice *effortless*.
   - **AegisMSP** (AWS MSP AI Hackathon): Combined **Strands Agents SDK + Bedrock AgentCore + Cedar Policy Enforcers** for multi-tenant incident triage & FinOps guardrails.
   - **Source:** `devpost.com` (`AWS AI Agent Global Hackathon` & `AWS MSP AI Hackathon`).

4. **Beacon Night Shift — 2nd Place / "Build It" (First Commit, Solo: Prashant Thakur `@prashantthakur77`)**
   - **Net-New Technical Details Beyond Existing Doc:**
     - **Explicit Dry-Run Under Locked-Down IAM:** Proposes allowlisted fixes, runs a dry-run under a restricted role, and requires explicit voice/text consent (`"approve fix one"`) before mutating state.
     - **Refuses to Declare Recovery Without Proof:** Step Functions loop **refuses to close the incident** until CloudWatch metrics confirm the alarm actually cleared. *(Exact conceptual twin of KohraRelay's Palwal freshness-locked hysteresis!)*
     - **Natural-Language "Sleep Contract":** Lets the user authorize bounded future silence/autonomy (*"only wake me if margin < 0"*).
   - **Source:** `wemakedevs.org` & YouTube demo (`Beacon Night Shift`).

5. **Environmental Hacks Winners — New Specific Mechanics (`builder.aws.com` & `wemakedevs.org`)**
   - **JunkSnap (Waste & Energy Winner, Team *OpenCode*):** **Disabled gallery uploads** — in-app camera only, ensuring *tamper-evident fresh GPS metadata* + **Rekognition** blurring faces/plates before storage + **Nova vision judge** rejecting invalid photos + auto-drafted letters citing actual civic regulations.
   - **Teesri Shikayat (Runner-Up, Aryan Gorde):** **Zero-install QR → Telegram Hindi voice note** + **deterministic spatial-temporal tripwire** (3 distinct homes, 250 m, 72 h) + *human volunteer gate* before community broadcast.
   - **Dhuaan (Runner-Up, *Jhadu uthao Parth*):** Every number in the agent's reply is **programmatically cross-checked against tool outputs** and rendered with an inline trust pill: **`"5/5 numbers verified"`** — works in EN/HI/Punjabi.
   - **ClearSky (Runner-Up, Team *Atherion*):** Single WhatsApp Hindi voice note → **3 role views** (officer, baler operator, industrial buyer).
   - **SuryaSaathi (Top Blog, Team *Mythos*):** Exact engineering quote from `builder.aws.com`: ***"a good monitoring system is quiet almost all the time"*** (119 commits in 4 days; satellite cross-check against Open-Meteo/NASA POWER to separate smog drops from hardware faults).
   - **FloodFlow (Top Blog, Team *3PLUS1*):** Single flooded-road photo → dry-reference comparison → vehicle-clearance decision + **Bedrock Converse** in EN/HI with **Amazon Polly** + ECS Fargate.
   - **Chhaon / छाँव (Top Blog, IIIT-Delhi):** Actionable *foot-navigation to nearest open cooling/shade point* for elderly & outdoor workers (not just a heat map!).

6. **Amazon Fast-Track Shortlisting Reality (Reddit + WeMakeDevs Community)**
   - **What triggers Fast-Track (Top 10 students, 2027/2028 cohorts):** Top-project rank → WeMakeDevs verification email (college ID/SheerID) → handoff to **Amazon University Talent Acquisition** (skips resume screen + OA, goes straight to technical/LP interviews).
   - **What Amazon SDE/Applied Scientist judges notice:** Clean Git commit progression across Dec 17–20, **explicit failure/rollback semantics** (dry-run, timeout, stale lock, fail-closed), cost-awareness (`$0.00/mo` idle + token budget), **honest calibration limits**, and **live AWS console proof** — not buzzword stuffing.

---

## 2. Top 10 Proven Winning Moves (Mapped to 30-Point Rubric + Fast-Track)

| # | Proven Winning Move | Winner Precedent | Rubric Criterion Unlocked | How KohraRelay Applies It |
|---|---------------------|------------------|---------------------------|---------------------------|
| **1** | **Deterministic Core Decides; LLM Only Explains + `"X/Y Facts Verified"` Badge** | *The Vayu Project*, *Dhuaan* (`5/5 verified`), *Pukaar* | **AWS (10)** · **Execution (4)** · **Fast-Track** | Add programmatic post-check verifying every train number, fare, delay, margin, and departure time in the Strands/Nova output against `alternate_services.json` + risk output; display **`7/7 facts verified`**. |
| **2** | **Refuse False Recovery Until Fresh Proof Arrives** | *Beacon Night Shift* (CloudWatch proof loop), *Kunal's Dec 17 Cold-Wave Guide* | **Idea (8)** · **Execution (4)** · **Fast-Track** | Already core in `risk_engine.py`! Elevate visually with a **side-by-side "Naive Tracker vs KohraRelay" diff** on Palwal (`"Naive says: Safe 26% ✅"` vs `"KohraRelay: RED HELD — 38m stale, p10 -10.4m"`). |
| **3** | **Explicit Expiry Clocks & Stale-Link Fallback** | *Kunal Kushwaha Dec 17 Winter Hacks Post* (`"Valid until 8:30"`) | **Idea (8)** · **Design (4)** | Put a live **`Advisory Valid Until HH:MM IST`** countdown badge on every alert + **Expired Advisory state** (with one-click jump to live status) on the Family Relay view. |
| **4** | **One-Tap Bilingual Recipient Confirmation (`"मिल गया" / "Leaving Now"`)** | *Pukaar* (`"मिल गया"`), *CampusEvac* (2-role sync) | **Idea (8)** · **Design (4)** · **Demo (4)** | Upgrade the Family Acknowledge button to offer **3 contextual pickup actions** (`"मिल गया / Leaving for NDLS"`, `"Waiting at Ajmeri Gate"`, `"Can't Reach — Trigger Backup"`), updating Step Functions `SendTaskSuccess` + AppSync live. |
| **5** | **Fail-Closed Policy Guardrail Shown Live With Exact `@id` Denial** | *Suraksha* (Cedar ConsentGuard), *AegisMSP* (Cedar + Strands), *RE-EARTH* | **AWS (10)** · **Fast-Track** | Keep the 3 interactive Cedar probes (`cancel_ticket → DENY`, `share_pnr → DENY in GREEN`, `escalate_family_relay → ALLOW`) and add a **4th "Prompt-Injection / Forged Agent Action" probe** showing Rust Cedar blocks it even if the LLM hallucinates. |
| **6** | **Asymmetric Two-Role Split-Screen (Traveler ↔ Waiting Family)** | *CampusEvac* (Best UI), *ClearSky*, *WristHeat* | **Design (4)** · **Demo (4)** | Make the **Passenger ↔ Family Console** share a real **QR / copyable read-only link (`?role=family&trip=...`)** plus a **WhatsApp-ready EN/HI copyable summary card** for zero-bandwidth relatives (no app install!). |
| **7** | **Actionable Civic/Legal Next-Step Artifact (Not Just an Alert)** | *JunkSnap* (auto-drafted civic letter), *Province* (filled Form 1040) | **Idea (8)** · **Execution (4)** | Auto-generate a **1-click copyable/printable "NDLS Missed-Connection / IRCTC TDR Advisory Note"** showing delay threshold, timestamped fog evidence, and alternate booking checklist *(labeled as advisory — verify official IRCTC rules)*. |
| **8** | **Quiet-By-Design + Honest Provenance & Negative-Result Disclosure** | *SuryaSaathi* (*"quiet almost all the time"*), *Dhuaan* (negative R²), *WristHeat* | **Idea (8)** · **Fast-Track** | In `GREEN` mode, visually show **Zero PNR Exposed · Quiet Mode Active** (like *Suraksha*). Add a compact **Provenance Legend** (`LIVE_WEATHER`, `REPLAY_DEC17`, `SIMULATED_PING`, `BEDROCK / FALLBACK`) + note calibrated heuristics openly. |
| **9** | **Cost & Quota Hardening Visible on Screen (`$0.00/mo idle`, `<3% of $200`)** | *Quench* (disclosed `$0.71` bug), *Suraksha* (fresh-account traps), *RE-EARTH* | **AWS (10)** · **Fast-Track** | Show a tiny **Ops / FinOps footer strip** or README/slide badge (`ap-south-1 · 12 services · $0.00/mo idle · $0.26–$1.35 per 500 rescues`). Amazon SDE judges LOVE FinOps discipline. |
| **10** | **Live AWS Console Proof Inside `<3:00` Video + Builder Center Writeup** | *All 14 Bharat Builds Top-7* + *Winter Hacks Official Rule* | **AWS (10)** · **Demo (4)** | Dedicate **0:30–0:35** of the 2:50 video to live Mumbai AWS Console (Step Functions graph with caught timeout, DynamoDB TTL + `AUDIT#`, S3 MP3, CloudWatch). Publish matching post on `builder.aws.com` for Fast-Track discoverability. |

---

## 3. Exact "Judge Aha Moments" Inside a 2:50 YouTube Demo Video

Keep the existing **2:50** budget in `docs/SUBMISSION_PACK.md` — **do NOT exceed 2:55**. Replace dead narration with these **5 punchy 8–15 second visual payoffs**:

1. **Aha #1 (`0:12–0:25`) — The "Naive Tracker Trap" Split:** Show *one line* comparing a standard tracker (`"38m late — looks fine"`) vs **KohraRelay's Fog-Adjusted `p10` Risk Card** (`"93.7% miss at MTJ · RED"`), opening directly on the **zero-login live Amplify URL** with **Expiry Clock (`Valid until HH:MM IST`)** visible.
2. **Aha #2 (`0:45–1:05`) — The Palwal Freshness-Lock Flip (SIGNATURE MOMENT):** On Step 4 (Palwal), pause 2 seconds on **`RED HELD (38m stale · point 26% · p10 -10.4m)`** with a red padlock icon — then click **"Test Fresh Ping (15m)"** and watch it cleanly transition **`RED → AMBER`** in real time. Judges immediately recognize this isn't a toy threshold.
3. **Aha #3 (`1:15–1:32`) — `"7/7 Facts Verified"` + Live Rust Cedar Denial:** Play 3 seconds of **Polly Neural Kajal (Hindi)** saying the exact rescue plan, pan over the green **`X/X facts verified against source JSON`** pill, then click `cancel_ticket` and flash **`DENIED by cedarpy · forbid-autonomous-ticket-mutation`**.
4. **Aha #4 (`1:42–2:08`) — Signal-Drop Timeout → `"मिल गया"` Bilingual Family Ack:** Split-screen Passenger (left) + Family Console (right). Fast-forward Step Functions 90s countdown (`4×` speed, timestamp visible) → Family screen flashes RED + **WhatsApp-ready EN/HI card** → tap **`"मिल गया · Leaving for NDLS"`** → Passenger immediately switches to **`Pickup Confirmed`** via AppSync Events WebSocket (`SendTaskSuccess`).
5. **Aha #5 (`2:15–2:43`) — Real `ap-south-1` AWS Evidence Blitz (4 rapid cuts, 7s each):**
   - Cut 1: **Step Functions Graph** showing *both* the `States.Timeout` branch fired AND `Succeeded` after family ack.
   - Cut 2: **DynamoDB** showing `active_rescue_id` lock cleared + `AUDIT#` Cedar rows + 7-day `ttl`.
   - Cut 3: **S3 Private Bucket** showing generated `en-IN` / `hi-IN` MP3 objects + zero public access.
   - Cut 4: **CloudWatch 5-widget Ops Dashboard** + single corner overlay: **`$0.00/mo idle · $1.35 / 500 rescues`**.

---

## 4. What Winners Explicitly AVOIDED (Common Losing Traps)

| Losing Trap | Evidence From Past Stops / Rules | What To Do Instead |
|-------------|----------------------------------|--------------------|
| **Dashboard-only plotting ("pretty map, no call")** | Environmental Hacks brief explicitly rejected pure AQI/weather charts; winners (*Vayu*, *WristHeat*, *Chhaon*) made **one binary/tri-state decision**. | Every screen centers on `GREEN / AMBER / RED` + one action + one owner. |
| **Trusting LLM prompts for safety or arithmetic** | *Vayu*, *Dhuaan*, *Pukaar*, *Suraksha* **never** let the LLM decide risk levels, invent numbers, or bypass authorization. | Pure-Python math + Rust Cedar `forbid` + programmatic fact-checker badge. |
| **Silent fake-AI fallback** | *FloodFlow* & *WristHeat* explicitly tagged fallback vs live vs simulated; judges penalize hidden mocks during code inspection. | Show `plan_source` (`bedrock_nova_2_lite` / `nova_lite_1` / `deterministic_fallback_bedrock_unavailable`) right in the UI. |
| **Auth walls / broken incognito links** | Signed-out judging (`<3:00` video, no Q&A). Any login screen or private repo/YouTube link kills Design + Execution + Video instantly. | Zero-login landing directly into **"Replay Dec 17 Fog Night"**; test URLs + YouTube in **incognito**. |
| **Crowded generic theme cloning** | Winter Hacks has **8+ `Blanket Run` / relief** clones. Generic fog weather maps (*FogGuard*, *DrishtiRoute*) also lack multi-leg rail math & family safety loops. | Own the **Multi-Leg Connection + Stale-Telemetry Hysteresis + Family Timeout Relay** moat. |
| **Over-engineering infrastructure on fresh AWS accounts** | *Suraksha* hit Lambda concurrency = 10, Bedrock CRIS IAM errors, and SFN circular IAM; *Quench* hit a `$0.71` transition bill bug from tight polling. | Keep **zero reserved concurrency**, API GW throttling (`10 rps`), 3-ARN Bedrock IAM, and 15m EventBridge polling. |
| **Rushing the demo video / running over `3:00`** | *RE-EARTH* scored `3/4` Video and missed top 7 despite `10/10` AWS; rules warn videos `>3:00` risk truncation/penalty. | Record **two hours before deadline**; lock runtime to **`2:45–2:52`**. |
| **Unverified SheerID / missing AI-tool disclosure / old git commits** | Official DQ rules (`wemakedevs.org/aws/winter`). | Disclose every AI tool honestly; keep fresh Dec 17–20 commit history; verify SheerID (or save open-ticket screenshot). |

---

## 5. Prioritized Build Plan for Today (Dec 20, 2026)

### A. MUST-BUILD TODAY (Non-Negotiable Core — Next 4 Hours)
1. **Deploy & Smoke-Test Live `ap-south-1` AWS Stack + Amplify URL** *(~2h)*
   - Bundle ARM64 `cedarpy 4.12.2` wheel, `cdk deploy`, confirm SNS email, run `smoke_live.py`, deploy `frontend/` to AWS Amplify Hosting, verify incognito. *Without this, AWS Usage (10/30) and Demo Video (4/30) collapse.*
2. **Programmatic LLM Fact-Verification Guard (`"X/Y facts verified"`)** *(~30–40m — backend + tiny UI pill)*
   - Directly ports *Dhuaan*'s & *The Vayu Project*'s winning trust pattern into `rescue_agent.py`. Reject/flag any train ID, fare, delay, or margin not present in the authoritative deterministic payload, and render the verified count in the Rescue Card.
3. **Interactive Freshness-Lock Proof + `"Naive Tracker vs KohraRelay"` Strip** *(~25m — frontend only)*
   - Show side-by-side why Palwal Step 4 holds `RED` (`26.4%` point vs `-10.4m p10` + `38m stale`) while a naive tracker falsely clears. Directly hits Idea (8), Execution (4), and Fast-Track SDE depth.
4. **Crisp 2:50 YouTube Demo + Live AWS Console Cuts + Incognito Check** *(~60–75m)*
   - Leave ≥30–45 min buffer before Midnight IST to submit on `wemakedevs.org/aws/winter/submit`.

### B. HIGH-ROI QUICK WINS (<45 min each — Do Right After Live Stack Is Green)
1. **Explicit `"Advisory Valid Until HH:MM IST"` Expiry Clock + Expired-Link State** *(~20m)*
   - Directly mirrors Kunal Kushwaha's official Dec 17 Winter Hacks blog post (*"Build a cold-wave alert that expires on time"*).
2. **One-Tap Bilingual Family Confirmation (`"मिल गया · Leaving for NDLS"` / `"At Ajmeri Gate"` / `"Backup Needed"`)** *(~25m)*
   - Directly mirrors *Pukaar*'s recipient-confirmed loop + adds Delhi-NDLS real-world specificity.
3. **Copyable WhatsApp-Ready EN/HI Relay Card (Zero-Bandwidth Share)** *(~20m)*
   - One click copies a clean bilingual message with Train status, `p10` risk, Expiry time, Pickup Gate, and alternate train/bus — zero app install for parents!
4. **4th Cedar Probe: `"Prompt-Injected Agent Tool Call → DENIED"`** *(~15m)*
   - Reuses existing `policy_guard.py` + UI drawer to visually prove deterministic authorization defeats LLM manipulation (stronger than *AegisMSP*/*Suraksha* demo).
5. **Quick AWS Builder Center Post (`builder.aws.com`)** *(~20m after submit or during video upload)*
   - Embed architecture diagram + Dec 17 Palwal math + honest limits — directly strengthens Amazon Fast-Track visibility.

### C. DO-NOT-BUILD TRAPS (Cut Ruthlessly Today)
- **NO Login / Cognito / User Accounts:** Hurts signed-out judge UX and wastes 60+ minutes.
- **NO Custom ML Delay Model Training:** Zero time for validated backtesting; our exact analytical `math.erf` + IMD model is cleaner, auditable, and strictly honest.
- **NO WhatsApp Business API / Meta Webhook Approval:** Impossible same-day; use **SNS + AppSync + one-click WhatsApp-ready share card** instead.
- **NO Live IRCTC Scraping (breaks ToS / CAPTCHA / fragile in demo):** Keep labeled `REPLAY_DEC17` + `SIMULATED_PING` + real `LIVE_WEATHER` (Open-Meteo).
- **NO 3D Globe / Heavy WebGL Animations:** Slows low-end devices and risks distracting from the calm 2:00 AM crisis UX (contrast *RE-EARTH* vs *Vayu*).
- **NO Multi-Agent Swarm Chatbox UI:** Judges prefer *one crisp decision + 1-tap action* over open-ended chatbots that hallucinate in recordings.

---

## 6. Reference Sources Checked (Primary & Public)
- WeMakeDevs Winter Hacks Official Page & Rules: `https://www.wemakedevs.org/aws/winter`
- WeMakeDevs Official Dec 17 Coaching Blog (*"Build a cold-wave alert that expires on time"*, Kunal Kushwaha): `https://www.wemakedevs.org` (Blog, Dec 17, 2026)
- WeMakeDevs Environmental Hacks Winners & Recap: `https://www.wemakedevs.org/aws/env/projects`
- WeMakeDevs First Commit Winners (`Suraksha`, `Beacon Night Shift`, `CampusEvac`): `https://www.wemakedevs.org` (First Commit Winners)
- AWS Builder Center Technical Writeups (`Suraksha`, `WristHeat`, `JunkSnap`, `Teesri Shikayat`, `Dhuaan`, `Quench`, `ClearSky`, `SuryaSaathi`, `FloodFlow`, `Chhaon`, `RE-EARTH`): `https://builder.aws.com`
- GitHub Repositories Verified: `https://github.com/kamilahmadhashmi/re-earth` · `https://github.com/VividhDesign/dhuaan` · `WristHeat` (`ap-south-1`)
- Devpost AWS Hackathons (`EcoLafaek`, `Province`, `AgentShell`, `Oratio`, `Drishti AI Navigator`, `Compliance Guardian`, `AegisMSP`, `Pukaar`): `https://devpost.com`
