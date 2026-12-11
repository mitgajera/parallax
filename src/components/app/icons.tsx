import type { ReactNode } from "react";

const PATHS: Record<string, ReactNode> = {
  markets: (
    <>
      <rect x="2" y="2" width="5" height="5" rx="1.4" />
      <rect x="9" y="2" width="5" height="5" rx="1.4" />
      <rect x="2" y="9" width="5" height="5" rx="1.4" />
      <rect x="9" y="9" width="5" height="5" rx="1.4" />
    </>
  ),
  opportunities: (
    <>
      <path d="M2 12 6 7.5l3 2.5L14 4" />
      <path d="M10 4h4v4" />
    </>
  ),
  weekend: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v3l2 1.5" />
    </>
  ),
  radar: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 8l4-4" />
    </>
  ),
  issuers: (
    <>
      <path d="M3 13V6l5-3 5 3v7" />
      <path d="M6 13V9h4v4" />
    </>
  ),
  watchlist: <path d="m8 2.3 1.7 3.6 3.9.5-2.9 2.7.8 3.9L8 11.1 4.5 13l.8-3.9-2.9-2.7 3.9-.5z" />,
  holdings: (
    <>
      <rect x="2" y="4" width="12" height="9" rx="2" />
      <path d="M5 4V3h6v1" />
    </>
  ),
  alerts: (
    <>
      <path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3z" />
      <path d="M6.5 14h3" />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4.6" />
      <path d="M10.5 10.5 14 14" />
    </>
  ),
  wallet: (
    <>
      <rect x="2" y="4" width="12" height="9" rx="2.2" />
      <path d="M10.5 8.5h1.5" />
      <path d="M4 4l6-2 1 2" />
    </>
  ),
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  menu: <path d="M2.5 5h11M2.5 8h11M2.5 11h11" />,
  info: (
    <>
      <circle cx="8" cy="8" r="6.2" />
      <path d="M8 7.3v3.6M8 5.1v.1" />
    </>
  ),
  sun: (
    <>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
    </>
  ),
  moon: <path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z" />,
  arrow: <path d="M4 8h8M8 4l4 4-4 4" />,
  trade: <path d="M3 5.5h9l-2.5-2.5M13 10.5H4l2.5 2.5" />,
};

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      {PATHS[name]}
    </svg>
  );
}
