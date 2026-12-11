import type { CSSProperties } from "react";

interface Mark {
  bg: string;
  icon?: string;
  color?: string;
  src?: string;
  fit?: number;
}

const FAVICON = (domain: string) => `https://www.google.com/s2/favicons?domain=${domain}&sz=256`;
const SSGA = "https://www.ssga.com/apple-touch-icon.png";
const DARK_ON_LIGHT = new Set(["apple", "spacex", "amd", "palantir"]);
const TILES = new Set(["GME", "SPY", "GLD"]);

const MARKS: Record<string, Mark> = {
  NVDA: { bg: "#76B900", icon: "nvidia" },
  AAPL: { bg: "#111114", icon: "apple" },
  TSLA: { bg: "#CC0000", icon: "tesla" },
  AMD: { bg: "#111114", icon: "amd" },
  GOOGL: { bg: "#ffffff", icon: "google", color: "4285F4" },
  SPCX: { bg: "#111114", icon: "spacex" },
  PLTR: { bg: "#101113", icon: "palantir" },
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

interface LogoProps {
  ticker: string;
  image?: string | null;
  size?: number;
  className?: string;
}

export function CompanyLogo({ ticker, image, size = 24, className }: LogoProps) {
  const mark = MARKS[ticker];
  const src = mark ? (mark.icon ? `https://cdn.simpleicons.org/${mark.icon}/${mark.color ?? "ffffff"}` : mark.src) : image;
  const fit = mark ? (mark.icon ? 0.54 : (mark.fit ?? 1)) : 1;
  const style = { "--s": `${size}px`, "--bg": mark?.bg ?? "#fff", "--fit": fit } as CSSProperties;
  return (
    <span className={className ? `logo ${className}` : "logo"} style={style}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      ) : (
        <b className="mono">{ticker.slice(0, 2)}</b>
      )}
    </span>
  );
}

export function BareLogo({ ticker, image, className }: Omit<LogoProps, "size">) {
  const mark = MARKS[ticker];
  const src = mark?.icon ? `https://cdn.simpleicons.org/${mark.icon}${DARK_ON_LIGHT.has(mark.icon) ? "/0c0c10" : ""}` : (mark?.src ?? image);
  if (!src) return null;
  const classes = ["bare", TILES.has(ticker) ? "tile" : "", className ?? ""].filter(Boolean).join(" ");
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={classes} src={src} alt="" referrerPolicy="no-referrer" />;
}

const ISSUER_IMAGES = "https://coin-images.coingecko.com/categories/images/";
const ISSUER_LOGOS: Record<string, string> = {
  xStocks: "20712/large/xstock_400x400.jpg?1777808932",
  "Ondo Finance": "20724/large/ondo_400x400.jpg?1777809000",
  "Backpack Securities": "102120898/large/Backpack_Securities.jpg?1781275108",
  Securitize: "102120879/large/Logomark_Black_With_Background.png?1779270352",
  PreStocks: "20732/large/prestock.png?1778205727",
  Tessera: "102120873/large/tessera.jpg?1781137641",
  "Tessera Tokenized Pre-IPO Assets": "102120873/large/tessera.jpg?1781137641",
  Republic: "102120864/large/republic.jpg?1777878577",
};

export function issuerLogo(name: string): string | null {
  const path = ISSUER_LOGOS[name];
  return path ? ISSUER_IMAGES + path : null;
}
