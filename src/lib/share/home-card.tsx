import { ImageResponse } from "next/og";
import registry from "@/data/registry.json";
import { cardFonts, loadImage, resolveLogo, type ResolvedLogo } from "./assets";
import { CARD_SIZE } from "./card";

const C = {
  bg: "#000000",
  text: "#f4f4f7",
  muted: "#b4b4c0",
  dim: "#74748a",
  tok: "#9a8aff",
  ink: "#ffd75e",
  hair: "rgba(255,255,255,0.16)",
  dark: "#0b0b10",
};

const CACHE_CONTROL = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

const STOCK_COUNT = registry.filter((asset) => asset.assetClass === "stock").length;
const ETF_COUNT = registry.filter((asset) => asset.assetClass === "etf").length;
const ISSUER_TOTAL = new Set(registry.flatMap((asset) => asset.tokens.map((token) => token.issuerName))).size;
const count = (value: number) => value.toLocaleString("en-US");

const TICKERS = ["NVDA", "TSLA", "AAPL", "META", "GOOGL", "AMZN", "SPCX"];

const ISSUERS = [
  { name: "xStocks", src: "/logos/issuers/xstocks.jpg" },
  { name: "Backpack", src: "/logos/issuers/backpack.jpg" },
  { name: "Ondo", src: "/logos/issuers/ondo.jpg" },
  { name: "PreStocks", src: "/logos/issuers/prestocks.png" },
  { name: "Securitize", src: "/logos/issuers/securitize.png" },
];

const EXTRA = [
  { key: "PAXG", src: "/logos/issuers/paxos.jpg" },
  { key: "XAUT", src: "/logos/issuers/tether.png" },
  { key: "XAUM", src: "/logos/issuers/matrixdock.jpg" },
  { key: "CG", src: "/logos/coingecko.png" },
];

interface Kit {
  logos: Map<string, ResolvedLogo>;
  issuers: (string | null)[];
  extra: Record<string, string | null>;
  display: string;
  serif: string;
  hand: string;
}

function Brand({ kit }: { kit: Kit }) {
  return (
    <div style={{ display: "flex", position: "absolute", left: 64, top: 54, alignItems: "center", gap: 16 }}>
      <div style={{ display: "flex", position: "relative", width: 42, height: 28 }}>
        <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: 28, height: 28, borderRadius: 999, background: C.text }} />
        <div style={{ display: "flex", position: "absolute", left: 14, top: 0, width: 28, height: 28, borderRadius: 999, border: `3.5px solid ${C.tok}`, background: "rgba(154,138,255,0.14)" }} />
      </div>
      <div style={{ display: "flex", fontFamily: kit.display, fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>Parallax</div>
    </div>
  );
}

function Headline({ kit, size }: { kit: Kit; size: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontFamily: kit.display, fontSize: size, fontWeight: 700, letterSpacing: -size * 0.035, lineHeight: 1.02 }}>The ultimate terminal</div>
      <div style={{ display: "flex", fontFamily: kit.serif, fontSize: Math.round(size * 1.18), color: C.tok, letterSpacing: -size * 0.02, lineHeight: 1 }}>for stocks on Solana.</div>
    </div>
  );
}

function Doodle({ x, y, w, h, d, color = C.ink, stroke = 4 }: { x: number; y: number; w: number; h: number; d: string; color?: string; stroke?: number }) {
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: "absolute", left: x, top: y }}>
      <path d={d} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function HandStar({ x, y, size, color }: { x: number; y: number; size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" style={{ position: "absolute", left: x, top: y }}>
      <path d="M16 3 C17 10 19 13 29 15 C20 17 17 20 16 29 C14 21 12 18 3 16 C11 14 14 11 16 3 Z" fill="none" stroke={color} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function ringPath(r: number): string {
  return `M0 ${-r} C${r * 0.56} ${-r} ${r} ${-r * 0.56} ${r} 0 C${r} ${r * 0.56} ${r * 0.56} ${r} 0 ${r} C${-r * 0.56} ${r} ${-r} ${r * 0.56} ${-r} 0 C${-r} ${-r * 0.56} ${-r * 0.56} ${-r} 0 ${-r}`;
}

function ImageDisc({ src, size }: { src: string | null; size: number }) {
  return (
    <div style={{ display: "flex", width: size, height: size, borderRadius: 999, overflow: "hidden", border: `1px solid ${C.hair}`, background: C.dark }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={size} height={size} />
      ) : null}
    </div>
  );
}

function TickerDisc({ kit, label, size }: { kit: Kit; label: string; size: number }) {
  return (
    <div style={{ display: "flex", width: size, height: size, borderRadius: 999, background: "#15151c", border: "1.5px solid rgba(154,138,255,0.55)", alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", fontFamily: kit.display, fontSize: Math.round(size * 0.3), fontWeight: 700, color: C.text, letterSpacing: 0.3 }}>{label}</div>
    </div>
  );
}

function LogoFace({ logo, size }: { logo: ResolvedLogo; size: number }) {
  return (
    <div style={{ display: "flex", width: size, height: size, borderRadius: 999, background: logo.bg, border: `1px solid ${C.hair}`, alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
      {logo.src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo.src} alt="" width={Math.round(size * logo.fit)} height={Math.round(size * logo.fit)} style={{ objectFit: "contain" }} />
      ) : (
        <div style={{ display: "flex", fontSize: size * 0.32, fontWeight: 600, color: C.dim }}>{logo.ticker.slice(0, 2)}</div>
      )}
    </div>
  );
}

function OrbitCard({ kit }: { kit: Kit }) {
  const cx = 1200;
  const cy = 315;
  const at = (radius: number, degrees: number, size: number) => {
    const angle = (degrees * Math.PI) / 180;
    return { left: Math.round(cx + Math.cos(angle) * radius - size / 2), top: Math.round(cy + Math.sin(angle) * radius - size / 2) };
  };
  const issuerAngles = [125, 152, 180, 208, 235];
  const stocks: [string, number][] = [["NVDA", 238], ["TSLA", 221], ["AAPL", 204], ["META", 187], ["GOOGL", 170], ["AMZN", 153], ["SPCX", 136]];
  const funds: { src: string | null; degrees: number; label?: string }[] = [
    { src: null, degrees: 206, label: "SPY" },
    { src: null, degrees: 191, label: "QQQ" },
    { src: kit.extra.PAXG, degrees: 176 },
    { src: kit.extra.XAUT, degrees: 161 },
    { src: kit.extra.XAUM, degrees: 146 },
  ];
  return (
    <>
      <svg width="1100" height="1100" viewBox="-550 -550 1100 1100" style={{ position: "absolute", left: cx - 550, top: cy - 550 }}>
        <path d={ringPath(420)} fill="none" stroke="rgba(154,138,255,0.16)" strokeWidth="2.5" strokeDasharray="2 10" strokeLinecap="round" />
        <path d={ringPath(284)} fill="none" stroke="rgba(154,138,255,0.26)" strokeWidth="2.5" strokeDasharray="2 10" strokeLinecap="round" />
        <path d={ringPath(150)} fill="none" stroke="rgba(255,215,94,0.30)" strokeWidth="2.5" strokeDasharray="2 10" strokeLinecap="round" />
      </svg>
      <div style={{ display: "flex", position: "absolute", left: cx - 58, top: cy - 58, width: 116, height: 116, borderRadius: 999, background: C.tok, opacity: 0.85, alignItems: "center", justifyContent: "center" }}>
        <div style={{ display: "flex", position: "relative", width: 72, height: 48, marginLeft: -24 }}>
          <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: 48, height: 48, borderRadius: 999, background: C.dark }} />
          <div style={{ display: "flex", position: "absolute", left: 24, top: 0, width: 48, height: 48, borderRadius: 999, border: `6px solid ${C.dark}` }} />
        </div>
      </div>
      {ISSUERS.map((issuer, index) => (
        <div key={issuer.name} style={{ display: "flex", position: "absolute", opacity: 0.94, ...at(150, issuerAngles[index], 54) }}>
          <ImageDisc src={kit.issuers[index]} size={54} />
        </div>
      ))}
      {stocks.map(([ticker, degrees]) => (
        <div key={ticker} style={{ display: "flex", position: "absolute", opacity: 0.94, ...at(284, degrees, 58) }}>
          <LogoFace logo={kit.logos.get(ticker)!} size={58} />
        </div>
      ))}
      {funds.map((fund, index) => (
        <div key={index} style={{ display: "flex", position: "absolute", opacity: 0.94, ...at(420, fund.degrees, 50) }}>
          {fund.label ? <TickerDisc kit={kit} label={fund.label} size={50} /> : <ImageDisc src={fund.src} size={50} />}
        </div>
      ))}
      <div style={{ display: "flex", position: "absolute", opacity: 0.85, left: 1062, top: 112, fontFamily: kit.hand, fontSize: 30, color: C.ink, transform: "rotate(-6deg)" }}>{`${ISSUER_TOTAL} issuers`}</div>
      <div style={{ display: "flex", position: "absolute", opacity: 0.85, left: 862, top: 8, fontFamily: kit.hand, fontSize: 30, color: C.tok, transform: "rotate(-4deg)" }}>{`${count(STOCK_COUNT)} stocks`}</div>
      <div style={{ display: "flex", position: "absolute", opacity: 0.85, left: 680, top: 54, fontFamily: kit.hand, fontSize: 30, color: C.muted, transform: "rotate(-10deg)" }}>{`${ETF_COUNT} ETFs + gold`}</div>
      <Brand kit={kit} />
      <div style={{ display: "flex", position: "absolute", left: 64, top: 160, flexDirection: "column" }}>
        <Headline kit={kit} size={60} />
        <svg width="330" height="26" viewBox="0 0 330 26" style={{ marginTop: 4, marginLeft: 130 }}>
          <path d="M4 16 C70 6 150 4 230 9 C270 11 300 14 326 10 M30 22 C110 15 200 14 300 19" fill="none" stroke={C.ink} strokeWidth="4" strokeLinecap="round" />
        </svg>
        <div style={{ display: "flex", fontSize: 25, color: C.muted, marginTop: 22, width: 520, lineHeight: 1.4 }}>Every tokenized stock, ETF and commodity on Solana, priced against the real thing.</div>
      </div>
      <svg width="62" height="62" viewBox="0 0 62 62" style={{ position: "absolute", left: 64, top: 512 }}>
        <path d="M32 6 C46 5 57 17 56 31 C56 46 45 57 31 56 C16 56 5 45 6 31 C6 18 16 7 29 6 M31 17 L31 32 L42 38" fill="none" stroke={C.tok} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div style={{ display: "flex", position: "absolute", left: 138, top: 520, fontFamily: kit.hand, fontSize: 36, color: C.tok, transform: "rotate(-3deg)" }}>24/7, even weekends</div>
      <HandStar x={596} y={140} size={30} color={C.ink} />
      <HandStar x={540} y={548} size={22} color={C.tok} />
      <HandStar x={1120} y={470} size={20} color={C.ink} />
      <Doodle x={540} y={404} w={200} h={90} stroke={3.5} color={C.ink} d="M8 70 C40 82 96 80 134 56 C156 42 170 28 186 12 M186 12 L170 14 M186 12 L184 28" />
      <div style={{ display: "flex", position: "absolute", left: 556, top: 482, fontFamily: kit.hand, fontSize: 30, color: C.ink, transform: "rotate(-6deg)" }}>all in one place</div>
      <Doodle x={136} y={562} w={250} h={20} stroke={3} color={C.tok} d="M4 12 C40 6 80 15 120 9 C160 3 200 14 246 7" />
      <div style={{ display: "flex", position: "absolute", left: 948, top: 570, alignItems: "center", gap: 10, background: "rgba(0,0,0,0.85)", border: `1px solid ${C.hair}`, borderRadius: 99, paddingLeft: 12, paddingRight: 16, paddingTop: 7, paddingBottom: 7 }}>
        <div style={{ display: "flex", fontSize: 17, color: C.dim }}>Data by</div>
        {kit.extra.CG ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={kit.extra.CG} alt="" width={24} height={24} style={{ borderRadius: 99 }} />
        ) : null}
        <div style={{ display: "flex", fontSize: 18, fontWeight: 600, color: C.text }}>CoinGecko</div>
      </div>
    </>
  );
}

export async function renderHomeCard(): Promise<ImageResponse> {
  const [fonts, resolved, issuers, extra] = await Promise.all([
    cardFonts(),
    Promise.all(TICKERS.map((ticker) => resolveLogo({ ticker, image: null }))),
    Promise.all(ISSUERS.map((issuer) => loadImage(issuer.src))),
    Promise.all(EXTRA.map((item) => loadImage(item.src))),
  ]);
  const has = (name: string) => fonts.some((font) => font.name === name);
  const kit: Kit = {
    logos: new Map(resolved.map((logo) => [logo.ticker, logo])),
    issuers,
    extra: Object.fromEntries(EXTRA.map((item, index) => [item.key, extra[index]])),
    display: has("Bricolage Grotesque") ? "Bricolage Grotesque" : "Geist",
    serif: has("Instrument Serif") ? "Instrument Serif" : "Geist",
    hand: has("Caveat") ? "Caveat" : "Geist",
  };
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", overflow: "hidden", background: C.bg, color: C.text, fontFamily: "Geist" }}>
        <OrbitCard kit={kit} />
      </div>
    ),
    { ...CARD_SIZE, fonts: fonts.length > 0 ? fonts : undefined, headers: { "cache-control": CACHE_CONTROL } },
  );
}
