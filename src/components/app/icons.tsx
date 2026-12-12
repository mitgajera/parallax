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
  user: (
    <>
      <circle cx="8" cy="5.5" r="2.8" />
      <path d="M2.8 13.6a5.4 5.4 0 0 1 10.4 0" />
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
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" />
      <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    </>
  ),
  check: <path d="m3 8.5 3 3 7-7" />,
  external: <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" />,
  logout: <path d="M6 13.5H3.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1H6M10.5 11l3-3-3-3M13.5 8H6" />,
  key: <path d="M10 2.5a3.5 3.5 0 1 1-2.6 5.85L2.5 13.25V15h2v-1.5H6V12h1.5l.9-.9A3.5 3.5 0 0 1 10 2.5ZM11 5.25h.01" />,
  share: <path d="M8 10V2.5M5 5.5l3-3 3 3M3.5 8.5v4a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-4" />,
  link: <path d="M6.5 9.5l3-3M7 4.5l1.2-1.2a2.6 2.6 0 0 1 3.6 3.6L10.6 8M9 11.5l-1.2 1.2a2.6 2.6 0 0 1-3.6-3.6L5.4 8" />,
  bolt: <path d="M9 1.5 3.5 9h4L7 14.5 12.5 7h-4L9 1.5Z" />,
  xlogo: <path d="M3 2.5h2.6l7.4 11H10.4L3 2.5ZM12.6 2.5 8.9 6.7M3.4 13.5l3.8-4.3" />,
  mail: (
    <>
      <rect x="2" y="3.5" width="12" height="9" rx="1.6" />
      <path d="m2.5 4.5 5.5 4.5 5.5-4.5" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      {PATHS[name]}
    </svg>
  );
}
