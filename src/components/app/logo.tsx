import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

interface Mark {
  bg: string;
  icon?: string;
  color?: string;
  src?: string;
  fit?: number;
}

const FAVICON = (domain: string) => `https://www.google.com/s2/favicons?domain=${domain}&sz=256`;
const SSGA = "https://www.ssga.com/apple-touch-icon.png";
const INK = "#1c1c22";

const MARKS: Record<string, Mark> = {
  NVDA: { bg: "#76B900", icon: "nvidia" },
  AAPL: { bg: INK, icon: "apple" },
  TSLA: { bg: "#CC0000", icon: "tesla" },
  AMD: { bg: INK, icon: "amd" },
  GOOGL: { bg: "#ffffff", icon: "google", color: "4285F4" },
  SPCX: { bg: INK, icon: "spacex" },
  AXP: { bg: "#006FCF", icon: "americanexpress" },
  PLTR: { bg: INK, icon: "palantir" },
  META: { bg: "#ffffff", icon: "meta", color: "0467DF" },
  AMZN: { bg: "#ffffff", src: "https://upload.wikimedia.org/wikipedia/commons/4/4a/Amazon_icon.svg", fit: 0.62 },
  MU: { bg: "#ffffff", src: FAVICON("micron.com"), fit: 0.66 },
  QQQ: { bg: "#ffffff", src: FAVICON("invesco.com"), fit: 0.7 },
  GME: { bg: "#000000", src: FAVICON("gamestop.com"), fit: 1 },
  MSTR: { bg: "#FF6C0E", src: FAVICON("strategy.com"), fit: 1 },
  SPY: { bg: "#1d3c34", src: SSGA, fit: 1 },
  GLD: { bg: "#1d3c34", src: SSGA, fit: 1 },
  CRCL: { bg: "#ffffff", src: "https://cdn.prod.website-files.com/668c08d1b8a9330bd1d786ad/669a20df8ac2810a6dd50e67_favicon-256.svg", fit: 0.74 },
};

export interface LogoMark {
  src: string | null;
  bg: string;
  fit: number;
}

export function logoMark(ticker: string, image?: string | null): LogoMark {
  const mark = MARKS[ticker];
  if (!mark) return { src: image ?? null, bg: "#24242c", fit: 1 };
  if (mark.icon) return { src: `https://cdn.simpleicons.org/${mark.icon}/${mark.color ?? "ffffff"}`, bg: mark.bg, fit: 0.54 };
  return { src: mark.src ?? null, bg: mark.bg, fit: mark.fit ?? 1 };
}

export function Logo({ ticker, image, size = 28, className }: { ticker: string; image?: string | null; size?: number; className?: string }) {
  const { src, bg, fit } = logoMark(ticker, image);
  const style = { "--s": `${size}px`, "--bg": bg, "--fit": fit } as CSSProperties;
  return (
    <span className={cn("logo", className)} style={style}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <b>{ticker.slice(0, 2)}</b>
      )}
    </span>
  );
}

const ISSUER_IMAGES = "https://coin-images.coingecko.com/categories/images/";
const ISSUERS: Record<string, string> = {
  xStocks: "20712/large/xstock_400x400.jpg?1777808932",
  "Ondo Finance": "20724/large/ondo_400x400.jpg?1777809000",
  "Backpack Securities": "102120898/large/Backpack_Securities.jpg?1781275108",
  Securitize: "102120879/large/Logomark_Black_With_Background.png?1779270352",
  PreStocks: "20732/large/prestock.png?1778205727",
  Tessera: "102120873/large/tessera.jpg?1781137641",
  "Tessera Tokenized Pre-IPO Assets": "102120873/large/tessera.jpg?1781137641",
  Republic: "102120864/large/republic.jpg?1777878577",
  Japaul: "102120845/large/FktRRjpl_400x400.png?1777518434",
  Matrixdock: "102120849/large/8-YP6YW7_400x400.jpg?1777521125",
  "MKS PAMP": "102120846/large/mks_finance_logo.jpg?1777521326",
  "Paxos Global": "102120857/large/paxos_400x400.jpg?1777808501",
  Tether: "102120848/large/Tether.png?1777808773",
  VNX: "102120855/large/vnx_400x400.jpg?1777808893",
};

export function issuerImage(name: string): string | null {
  const path = ISSUERS[name];
  return path ? ISSUER_IMAGES + path : null;
}

export function IssuerLogo({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  const src = issuerImage(name);
  return (
    <span className={cn("ilogo", className)} title={name} style={{ "--s": `${size}px` } as CSSProperties}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" />
      ) : (
        <b>{name.slice(0, 1)}</b>
      )}
    </span>
  );
}
