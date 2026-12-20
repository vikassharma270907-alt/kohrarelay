import React from 'react';
import { Server, ShieldCheck, Info } from 'lucide-react';

const AWS_SERVICES = [
  ['AWS Amplify Hosting', 'Zero-login React/Vite SPA delivery (avoids fresh-account CloudFront holds)'],
  ['API Gateway HTTP API v2', '10 CORS-enabled routes (/health, /sweep, /policy-matrix, /contract) + 10 rps throttling'],
  ['AWS Lambda (Python 3.12 ARM64)', '512 MB, NO reserved concurrency (fresh-account safe, $0 idle)'],
  ['Amazon DynamoDB (Single-Table)', 'PAY_PER_REQUEST, 7-day TTL, GSI1 poller, conditional rescue lock'],
  ['AWS Step Functions Standard', '5-state waitForTaskToken flow with explicit resultPath & failsafe catch'],
  ['Amazon EventBridge Scheduler', '15-min GSI1 active-trip poller emitting CorridorVisibilityM metrics'],
  ['Amazon Bedrock (Nova 2 Lite)', 'Global CRIS → APAC Nova Lite 1.0 → verified deterministic fallback'],
  ['Strands Agents SDK', 'BedrockModel(streaming=False) + Cedar-gated @tool ranker + fact verifier'],
  ['AWS Cedar (cedarpy 4.12.2)', '6 @id-annotated fail-closed Rust policy checks on concrete Trip entity'],
  ['Amazon Polly Neural (Kajal)', 'Bilingual en-IN & hi-IN MP3 briefs stored in private S3'],
  ['Amazon S3 Private Vault', 'BLOCK_ALL, SSE-S3, CORS GET/HEAD, 7-day expiry, 15-min presigned URLs'],
  ['AppSync Events + SNS + CloudWatch', 'Managed WS pub/sub + email alerts + 5-widget KohraRelay-Ops dashboard'],
];

export const ArchitectureView: React.FC = () => (
  <div className="space-y-4">
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-bold text-slate-900 mb-3">
        <Server className="w-4 h-4 text-indigo-700" />
        End-to-End Serverless Architecture (ap-south-1 · Mumbai · $0.00/mo Idle)
      </div>
      <div className="overflow-x-auto">
        <svg
          viewBox="0 0 880 262"
          className="w-full min-w-[640px] h-auto bg-slate-50 rounded-lg border border-slate-200 p-2"
          role="img"
          aria-label="KohraRelay AWS serverless architecture diagram showing Edge and Clients, Deterministic Core, Rescue and AI Guardrails, and Voice, Realtime and Ops including bidirectional AppSync Events WebSockets."
        >
        <title>KohraRelay AWS Serverless Architecture (ap-south-1)</title>
        <defs>
          <marker id="arr" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#475569" />
          </marker>
          <marker id="arrWs" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#1D4ED8" />
          </marker>
        </defs>

        {[
          { x: 16, y: 18, w: 185, h: 214, title: 'EDGE & CLIENTS', fill: '#EFF6FF', stroke: '#93C5FD' },
          { x: 226, y: 18, w: 195, h: 214, title: 'DETERMINISTIC CORE', fill: '#F0FDF4', stroke: '#86EFAC' },
          { x: 446, y: 18, w: 195, h: 214, title: 'RESCUE & AI GUARDRAILS', fill: '#FEF2F2', stroke: '#FCA5A5' },
          { x: 666, y: 18, w: 198, h: 214, title: 'VOICE, REALTIME & OPS', fill: '#F5F3FF', stroke: '#C4B5FD' },
        ].map((box) => (
          <g key={box.title}>
            <rect
              x={box.x}
              y={box.y}
              width={box.w}
              height={box.h}
              rx="10"
              fill={box.fill}
              stroke={box.stroke}
              strokeWidth="1.5"
            />
            <text x={box.x + 12} y={box.y + 20} fontSize="9.5" fontWeight="800" fill="#1E293B">
              {box.title}
            </text>
          </g>
        ))}

        {/* Edge nodes */}
        {[
          { y: 50, t: 'Passenger & Family SPA', s: 'AWS Amplify Hosting' },
          { y: 108, t: 'API Gateway HTTP API v2', s: '10 Routes · 10 rps Throttle' },
          { y: 166, t: 'AppSync Events WS', s: 'Managed Pub/Sub · ka 60s' },
        ].map((n) => (
          <g key={n.t}>
            <rect x="30" y={n.y} width="157" height="44" rx="7" fill="#0F172A" />
            <text x="108" y={n.y + 19} fontSize="10" fontWeight="700" fill="#fff" textAnchor="middle">
              {n.t}
            </text>
            <text x="108" y={n.y + 33} fontSize="8.5" fill="#CBD5E1" textAnchor="middle">
              {n.s}
            </text>
          </g>
        ))}

        {/* Core nodes */}
        {[
          { y: 50, t: 'EventBridge Scheduler', s: '15m GSI1 Active Poll' },
          { y: 108, t: 'Lambda Risk Engine', s: 'Pure Python · math only' },
          { y: 166, t: 'DynamoDB Single-Table', s: '7d TTL · Conditional Lock' },
        ].map((n) => (
          <g key={n.t}>
            <rect x="240" y={n.y} width="167" height="44" rx="7" fill="#166534" />
            <text x="323" y={n.y + 19} fontSize="10" fontWeight="700" fill="#fff" textAnchor="middle">
              {n.t}
            </text>
            <text x="323" y={n.y + 33} fontSize="8.5" fill="#DCFCE7" textAnchor="middle">
              {n.s}
            </text>
          </g>
        ))}

        {/* Rescue nodes */}
        {[
          { y: 50, t: 'Step Functions Standard', s: 'waitForTaskToken · 90s' },
          { y: 108, t: 'AWS Cedar Policy Guard', s: 'Fail-Closed Rust · 6 Rules' },
          { y: 166, t: 'Strands + Bedrock Nova', s: '2 Lite → Lite 1.0 → Template' },
        ].map((n) => (
          <g key={n.t}>
            <rect x="460" y={n.y} width="167" height="44" rx="7" fill="#991B1B" />
            <text x="543" y={n.y + 19} fontSize="10" fontWeight="700" fill="#fff" textAnchor="middle">
              {n.t}
            </text>
            <text x="543" y={n.y + 33} fontSize="8.5" fill="#FEE2E2" textAnchor="middle">
              {n.s}
            </text>
          </g>
        ))}

        {/* Voice/Realtime nodes */}
        {[
          { y: 50, t: 'Polly Kajal (en-IN/hi-IN)', s: 'Private S3 · 15m Presign' },
          { y: 108, t: 'Amazon SNS Alerts', s: 'Passenger & Family Email' },
          { y: 166, t: 'CloudWatch Ops', s: '5-Widget Dashboard' },
        ].map((n) => (
          <g key={n.t}>
            <rect x="680" y={n.y} width="170" height="44" rx="7" fill="#4C1D95" />
            <text x="765" y={n.y + 19} fontSize="10" fontWeight="700" fill="#fff" textAnchor="middle">
              {n.t}
            </text>
            <text x="765" y={n.y + 33} fontSize="8.5" fill="#EDE9FE" textAnchor="middle">
              {n.s}
            </text>
          </g>
        ))}

        {/* Standard HTTP/Orchestration Arrows */}
        {[
          'M108 94 L108 108',
          'M187 130 L240 130',
          'M407 130 L460 72',
          'M543 94 L543 108',
          'M543 152 L543 166',
          'M627 72 L680 72',
          'M627 130 L680 130',
          'M323 94 L323 108',
          'M323 152 L323 166',
        ].map((d) => (
          <path key={d} d={d} stroke="#475569" strokeWidth="1.8" fill="none" markerEnd="url(#arr)" />
        ))}

        {/* AppSync Events WS Arrows: Client <-> AppSync + Risk Engine -> AppSync */}
        <path
          d="M240 142 L187 184"
          stroke="#1D4ED8"
          strokeWidth="1.8"
          strokeDasharray="4 3"
          fill="none"
          markerEnd="url(#arrWs)"
        />
        <path
          d="M30 192 Q18 130 30 68"
          stroke="#1D4ED8"
          strokeWidth="1.8"
          strokeDasharray="4 3"
          fill="none"
          markerEnd="url(#arrWs)"
        />
        <path
          d="M30 80 Q23 130 30 176"
          stroke="#1D4ED8"
          strokeWidth="1.5"
          strokeDasharray="4 3"
          fill="none"
          markerEnd="url(#arrWs)"
        />

        {/* Legend */}
        <g transform="translate(20, 240)">
          <line x1="0" y1="6" x2="22" y2="6" stroke="#475569" strokeWidth="1.8" markerEnd="url(#arr)" />
          <text x="28" y="10" fontSize="9.5" fill="#334155" fontWeight="600">
            REST / Lambda / Orchestration
          </text>
          <line
            x1="215"
            y1="6"
            x2="237"
            y2="6"
            stroke="#1D4ED8"
            strokeWidth="1.8"
            strokeDasharray="4 3"
            markerEnd="url(#arrWs)"
          />
          <text x="243" y="10" fontSize="9.5" fill="#1E3A8A" fontWeight="600">
            Real-time Events (Risk Engine → AppSync ↔ Client WS)
          </text>
        </g>
        </svg>
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {AWS_SERVICES.map(([svc, desc]) => (
        <div
          key={svc}
          className="bg-white rounded-lg border border-slate-200 p-3 flex items-start gap-2.5"
        >
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            <div className="text-xs font-bold text-slate-900">{svc}</div>
            <div className="text-[11px] text-slate-600">{desc}</div>
          </div>
        </div>
      ))}
    </div>

    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-start gap-2.5 text-xs text-slate-700">
      <Info className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
      <div className="space-y-1">
        <strong>Honest Limits &amp; Engineering Disclosure:</strong>
        <p>
          Visibility bands follow IMD terminology (Very Dense ≤50 m, Dense 50–200 m, Moderate
          200–500 m, Shallow 500–1,000 m). The speed-penalty coefficient (0.28 min/km), staleness
          variance growth, and hysteresis thresholds are{' '}
          <strong>KohraRelay&apos;s calibrated engineering heuristics</strong>, not an official
          Indian Railways operational formula. Because public real-time IRCTC PNR APIs are
          unavailable, train delay feeds use labeled <code>REPLAY_DEC17</code> and{' '}
          <code>SIMULATED_PING</code> fixtures paired with live keyless Open-Meteo weather (
          <code>LIVE_WEATHER</code>). Alternate train/bus schedules and IRCTC Rule 13(3) TDR
          estimates are clearly tagged sample fixtures/advisories.
        </p>
      </div>
    </div>
  </div>
);
