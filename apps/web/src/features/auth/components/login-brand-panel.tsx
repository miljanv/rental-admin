import { CalendarRange, FileCheck2, Fuel } from 'lucide-react';
import Image from 'next/image';

import { APP_NAME } from '@/lib/env';

const HIGHLIGHTS = [
  { icon: CalendarRange, text: 'Vožnje, serije i raspored vozača' },
  { icon: FileCheck2, text: 'Fakture i slanje na SEF' },
  { icon: Fuel, text: 'Gorivo, troškovi i kartice partnera' },
] as const;

/** Route stops drawn on the illustration, in the SVG's 600 × 600 space. */
const STOPS = [
  { x: 520, y: 390 },
  { x: 480, y: 170 },
] as const;

function RouteIllustration() {
  return (
    <svg
      viewBox="0 0 600 600"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
      preserveAspectRatio="xMaxYMid slice"
    >
      <defs>
        <pattern id="login-grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" fill="none" stroke="currentColor" strokeOpacity="0.06" />
        </pattern>
        <radialGradient id="login-glow" cx="80%" cy="15%" r="60%">
          <stop offset="0%" stopColor="#c5f04a" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#c5f04a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="600" height="600" fill="url(#login-grid)" />
      <rect width="600" height="600" fill="url(#login-glow)" />
      <path
        d="M470 600 C 470 520, 560 470, 520 390 S 420 260, 480 170 S 560 60, 540 0"
        fill="none"
        stroke="#c5f04a"
        strokeOpacity="0.16"
        strokeWidth="26"
        strokeLinecap="round"
      />
      <path
        d="M470 600 C 470 520, 560 470, 520 390 S 420 260, 480 170 S 560 60, 540 0"
        fill="none"
        stroke="#c5f04a"
        strokeOpacity="0.7"
        strokeWidth="2"
        strokeDasharray="10 12"
        strokeLinecap="round"
      />
      {STOPS.map((stop) => (
        <g key={`${stop.x}-${stop.y}`}>
          <circle cx={stop.x} cy={stop.y} r="16" fill="#c5f04a" fillOpacity="0.15" />
          <circle cx={stop.x} cy={stop.y} r="6" fill="#c5f04a" />
        </g>
      ))}
    </svg>
  );
}

/** Left half of the sign-in screen: brand, a route illustration and what the app covers. */
export function LoginBrandPanel() {
  return (
    <aside className="bg-sidebar text-sidebar-foreground border-sidebar-border relative hidden overflow-hidden border-r lg:flex lg:flex-col lg:justify-between lg:p-12">
      <RouteIllustration />

      <div className="relative flex items-center gap-3">
        <Image src="/logo.png" alt="" width={40} height={40} className="size-10 rounded-xl" />
        <span className="font-heading text-lg font-bold tracking-tight">{APP_NAME}</span>
      </div>

      <div className="relative max-w-md space-y-8">
        <div className="space-y-4">
          <p className="text-sidebar-primary font-mono text-[11px] tracking-[0.2em] uppercase">
            Za autoprevoznike
          </p>
          <h2 className="font-heading text-4xl leading-tight font-semibold tracking-tight">
            Cela firma na jednom mestu, od polaska do naplate.
          </h2>
          <p className="text-sidebar-foreground/65 text-base leading-relaxed">
            Vožnje, vozači, vozni park i finansije u jednoj aplikaciji, bez tabela i papira.
          </p>
        </div>

        <ul className="space-y-3">
          {HIGHLIGHTS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3 text-sm">
              <span className="bg-sidebar-primary/12 text-sidebar-primary flex size-8 items-center justify-center rounded-lg">
                <Icon className="size-4" />
              </span>
              <span className="text-sidebar-foreground/85">{text}</span>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-sidebar-foreground/45 relative text-xs">
        © {new Date().getFullYear()} {APP_NAME}
      </p>
    </aside>
  );
}
