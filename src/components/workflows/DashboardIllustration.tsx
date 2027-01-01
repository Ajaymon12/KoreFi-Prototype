import { useId } from "react";

/** A sales file turning into a dashboard: totals, sales by day, and channels side by side. Drawn like
 *  module/Illustration: soft layers, one orange accent, Foundation tokens so it follows light and dark. */
export function DashboardIllustration({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  const line = "var(--gray-700)";
  const soft = "var(--gray-500)";
  const days = [22, 30, 26, 38, 34, 52, 44];
  return (
    <svg viewBox="0 0 340 220" fill="none" aria-hidden className={className}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--brand-700)" />
          <stop offset="1" stopColor="var(--brand-900)" />
        </linearGradient>
      </defs>
      <rect x="8" y="46" width="150" height="30" rx="15" fill="var(--gray-400)" />
      <rect x="196" y="158" width="138" height="30" rx="15" fill="var(--gray-400)" />
      <ellipse cx="184" cy="204" rx="118" ry="7" fill="#000" opacity="0.09" />

      {/* The dashboard */}
      <rect x="78" y="20" width="226" height="176" rx="14" fill="var(--gray-100)" stroke={line} strokeWidth="2" />
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${94 + i * 66} 36)`}>
          <rect width="60" height="36" rx="7" fill="var(--gray-300)" />
          <rect x="9" y="9" width="24" height="4" rx="2" fill={soft} />
          <rect x="9" y="19" width={[40, 32, 36][i]} height="8" rx="4" fill={i ? line : "var(--brand-900)"} />
        </g>
      ))}
      {/* Sales by day, the best one in orange */}
      {days.map((h, i) => (
        <rect key={i} x={96 + i * 15} y={180 - h * 1.5} width="10" height={h * 1.5} rx="4" fill={i === 5 ? `url(#${id})` : soft} />
      ))}
      <path d="M94 184h108" stroke={line} strokeWidth="2" strokeLinecap="round" />
      {/* Channels side by side */}
      {[66, 46, 30].map((w, i) => (
        <g key={w} transform={`translate(220 ${100 + i * 29})`}>
          <rect width="26" height="4" rx="2" fill={line} />
          <rect y="10" width="68" height="7" rx="3.5" fill="var(--gray-300)" />
          <rect y="10" width={w} height="7" rx="3.5" fill={i ? soft : "var(--brand-900)"} />
        </g>
      ))}

      {/* The sales file going in */}
      <g transform="rotate(-8 56 140)">
        <rect x="22" y="98" width="66" height="82" rx="9" fill="var(--gray-100)" stroke={line} strokeWidth="2" />
        <rect x="32" y="109" width="24" height="5" rx="2.5" fill="var(--brand-900)" />
        <path d="M32 123h46v46H32zM32 138.3h46M32 153.6h46M55 123v46" stroke={soft} strokeWidth="2" strokeLinejoin="round" />
      </g>
      <path d="M40 88C40 66 50 54 66 50" stroke="var(--brand-900)" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 7" />
      <path d="M60 43l10 6-8 9" stroke="var(--brand-900)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
