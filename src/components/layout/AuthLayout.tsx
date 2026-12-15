import React from 'react';
import { MessageSquare, Target, Network } from 'lucide-react';

interface AuthLayoutProps {
  children: React.ReactNode;
  /** Signed in: the form leaves and a short "opening" note takes its place. */
  leaving?: boolean;
}

const POINTS = [
  { Icon: MessageSquare, title: 'Built in conversation', desc: 'Describe the decision; the table takes shape as you talk.' },
  { Icon: Target, title: 'Goal-seeking model', desc: 'Set a target and see the values that reach it.' },
  { Icon: Network, title: 'See where change comes from', desc: 'Breakdowns, waterfalls and a tree you can arrange.' },
];

/** A small static picture of the results tree for the brand panel. */
function TreePicture() {
  const box = (x: number, y: number, title: string, a: string, b: string, pct: string, w = 150) => (
    <g transform={`translate(${x},${y})`}>
      <rect width={w} height={50} rx={8} fill="rgba(255,255,255,.07)" stroke="rgba(255,255,255,.18)" />
      <text x={10} y={18} fontSize="11" fontWeight={700} fill="#fff">{title}</text>
      <text x={10} y={34} fontSize="10" fill="rgba(255,255,255,.65)">{a} → <tspan fill="#fff" fontWeight={700}>{b}</tspan></text>
      <text x={w - 8} y={34} fontSize="10" fontWeight={700} textAnchor="end" fill="#8CC8FF">{pct}</text>
      <rect x={10} y={40} width={w - 20} height={3} rx={1.5} fill="rgba(255,255,255,.12)" />
      <rect x={10} y={40} width={(w - 20) * Math.min(1, parseFloat(pct) / 20)} height={3} rx={1.5} fill="#4BA3F5" />
    </g>
  );
  const edge = (x1: number, y1: number, x2: number, y2: number, w: number) => {
    const mx = (x1 + x2) / 2;
    return <path d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke="rgba(140,200,255,.45)" strokeWidth={w} strokeLinecap="round" />;
  };
  return (
    <svg viewBox="0 0 520 230" className="w-full h-auto" role="img" aria-label="Example: a total split into the rows that drive its change">
      {edge(150, 115, 190, 55, 5)}
      {edge(150, 115, 190, 175, 2.5)}
      {edge(340, 55, 370, 25, 3)}
      {edge(340, 55, 370, 85, 2)}
      {box(0, 90, 'Total revenue', '602', '650', '+8.0%')}
      {box(190, 30, 'Software', '225', '262', '+16.3%')}
      {box(190, 150, 'Services', '125', '137', '+9.2%')}
      {box(370, 0, 'Q4 2024', '27', '34', '+25.6%', 140)}
      {box(370, 62, 'Q3 2024', '25', '32', '+25.6%', 140)}
    </svg>
  );
}

export default function AuthLayout({ children, leaving = false }: AuthLayoutProps) {
  return (
    <div className="flex h-screen w-screen overflow-hidden font-sans bg-page">
      {/* Brand panel */}
      <div
        className="hidden lg:flex lg:w-[50%] xl:w-[55%] h-full p-12 flex-col justify-between relative overflow-hidden text-white"
        style={{ background: 'radial-gradient(120% 90% at 85% 10%, #1D4FB8 0%, rgba(29,79,184,0) 55%), linear-gradient(160deg, #0B1230 0%, #172C8A 100%)' }}
      >
        <img src="/brand/inferalytics-logo-white.svg" alt="Inferalytics" className="h-8 w-auto self-start" />

        <div className="flex flex-col gap-9 max-w-[540px] mx-auto w-full">
          <div className="flex flex-col gap-3">
            <h1 className="text-[34px] xl:text-[40px] font-bold leading-[1.12] tracking-tight">
              Understand your business.<br />Explore what's possible.
            </h1>
            <p className="text-[14.5px] text-white/70 leading-relaxed max-w-[470px]">
              Decision intelligence that brings together AI, data and human expertise to create a living model of your business.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[.03] p-5">
            <TreePicture />
          </div>

          <ul className="grid grid-cols-3 gap-5">
            {POINTS.map(({ Icon, title, desc }) => (
              <li key={title} className="flex flex-col gap-1.5">
                <Icon className="h-[18px] w-[18px] text-[#8CC8FF]" />
                <span className="text-[13px] font-semibold">{title}</span>
                <span className="text-[12px] text-white/60 leading-snug">{desc}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="text-[12px] text-white/45">© {new Date().getFullYear()} Inferalytics</div>
      </div>

      {/* Form column */}
      <div className="flex-1 lg:w-[50%] xl:w-[45%] h-full overflow-y-auto flex flex-col items-center justify-center p-6">
        <img src="/brand/inferalytics-logo-full.svg" alt="Inferalytics" className="h-7 w-auto mb-8 lg:hidden" />
        <div className="relative w-full max-w-[390px] animate-float-up">
          <div className={leaving ? 'v-leave-up' : ''} inert={leaving}>{children}</div>
          {leaving && (
            <div className="v-stg absolute inset-0 flex items-center justify-center gap-2.5 text-[14px] font-semibold text-ink" style={{ animationDelay: '180ms' }} role="status" data-testid="auth-leaving">
              <span className="v-spin" />Opening your workspaces…
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
