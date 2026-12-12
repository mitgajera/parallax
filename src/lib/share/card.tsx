import { ImageResponse } from "next/og";
import type { ReactNode } from "react";
import { cardFonts, hasMonoFont, resolveLogo, siteHost, withTimeout, type ResolvedLogo } from "./assets";
import { BRAND_HEADLINE, type CardContent, type CardRow, type CardSpark, type CardTone, type CardValue, type GapValue, type StripItem } from "./content";

export const CARD_SIZE = { width: 1200, height: 630 };
export const CARD_CONTENT_TYPE = "image/png";
const DATA_TIMEOUT_MS = 4000;
const CACHE_CONTROL = "public, max-age=300, s-maxage=600, stale-while-revalidate=3600";

const C = {
  bg: "#000000",
  panel: "#0a0a0a",
  raise: "#161616",
  hair: "rgba(255,255,255,0.09)",
  hair2: "rgba(255,255,255,0.14)",
  text: "#ededf2",
  muted: "#9a9aa8",
  dim: "#868696",
  tok: "#9a8aff",
  tokBg: "rgba(139,120,255,0.14)",
  up: "#2fbf7f",
  down: "#f2555f",
};

const SANS = "Geist";
let MONO = "Geist";

function toneColor(tone: CardTone | undefined): string {
  if (tone === "up") return C.up;
  if (tone === "down") return C.down;
  if (tone === "drift") return C.muted;
  if (tone === "token") return C.tok;
  return C.text;
}

function Mark({ size }: { size: number }) {
  const k = size / 16;
  return (
    <div style={{ display: "flex", position: "relative", width: 24 * k, height: 16 * k }}>
      <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: 16 * k, height: 16 * k, borderRadius: 999, background: C.text }} />
      <div
        style={{
          display: "flex",
          position: "absolute",
          left: 8 * k,
          top: 0,
          width: 16 * k,
          height: 16 * k,
          borderRadius: 999,
          border: `${2 * k}px solid ${C.tok}`,
          background: C.tokBg,
        }}
      />
    </div>
  );
}

function Arrow({ direction, size, color }: { direction: "up" | "down"; size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10">
      <path d={direction === "up" ? "M5 1.2 L9.4 8.8 L0.6 8.8 Z" : "M5 8.8 L9.4 1.2 L0.6 1.2 Z"} fill={color} />
    </svg>
  );
}

function LogoDisc({ logo, size }: { logo: ResolvedLogo; size: number }) {
  return (
    <div
      style={{
        display: "flex",
        width: size,
        height: size,
        borderRadius: 999,
        background: logo.bg,
        border: `1px solid ${C.hair2}`,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {logo.src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo.src} alt="" width={Math.round(size * logo.fit)} height={Math.round(size * logo.fit)} style={{ objectFit: "contain" }} />
      ) : (
        <div style={{ display: "flex", fontSize: size * 0.34, fontWeight: 600, color: C.muted, letterSpacing: -0.5 }}>{logo.ticker.slice(0, 2)}</div>
      )}
    </div>
  );
}

function Pill({ children, color = C.muted, mono = false }: { children: ReactNode; color?: string; mono?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        height: 38,
        padding: "0 16px",
        borderRadius: 999,
        border: `1px solid ${C.hair2}`,
        color,
        fontSize: 19,
        fontWeight: 500,
        fontFamily: mono ? MONO : SANS,
      }}
    >
      {children}
    </div>
  );
}

function BigValue({ value, size }: { value: CardValue; size: number }) {
  const color = toneColor(value.tone);
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {value.caption && <div style={{ display: "flex", fontSize: 22, color: C.muted, marginBottom: 6 }}>{value.caption}</div>}
      <div style={{ display: "flex", alignItems: "center", gap: size * 0.16 }}>
        {value.arrow && <Arrow direction={value.arrow} size={size * 0.46} color={color} />}
        <div style={{ display: "flex", fontFamily: /\d/.test(value.text) ? MONO : SANS, fontSize: size, fontWeight: /\d/.test(value.text) ? 500 : 600, color, letterSpacing: -size * 0.04, lineHeight: 1 }}>{value.text}</div>
      </div>
      <div style={{ display: "flex", fontSize: 24, color: value.tone === "drift" ? C.muted : C.text, marginTop: 14, opacity: value.tone === "drift" ? 1 : 0.86 }}>{value.label}</div>
    </div>
  );
}

function Rows({ rows, width, children }: { rows: CardRow[]; width: number; children?: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width,
        padding: "6px 28px",
        background: C.panel,
        border: `1px solid ${C.hair}`,
        borderRadius: 22,
      }}
    >
      {rows.map((row, index) => (
        <div
          key={row.label}
          style={{
            display: "flex",
            flexDirection: "column",
            padding: row.bar !== undefined ? "11px 0" : "16px 0",
            borderBottom: index < rows.length - 1 || children ? `1px solid ${C.hair}` : "none",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 22, color: C.muted }}>{row.label}</div>
              {row.note && <div style={{ display: "flex", fontSize: 18, color: C.dim, marginTop: 2 }}>{row.note}</div>}
            </div>
            <div style={{ display: "flex", flexShrink: 0, fontFamily: MONO, fontSize: 28, fontWeight: 500, color: toneColor(row.tone), whiteSpace: "nowrap" }}>{row.value}</div>
          </div>
          {row.bar !== undefined && (
            <div style={{ display: "flex", height: 6, marginTop: 10, background: C.raise, borderRadius: 3 }}>
              <div style={{ display: "flex", width: `${Math.max(0, Math.min(100, row.bar))}%`, background: C.tok, borderRadius: 3 }} />
            </div>
          )}
        </div>
      ))}
      {children}
    </div>
  );
}

function Spark({ spark, width }: { spark: CardSpark; width: number }) {
  const height = 64;
  const pad = 4;
  const min = Math.min(0, ...spark.points);
  const max = Math.max(0, ...spark.points);
  const span = max - min || 1;
  const x = (index: number) => pad + (index / (spark.points.length - 1)) * (width - pad * 2);
  const y = (value: number) => pad + ((max - value) / span) * (height - pad * 2);
  const path = spark.points.map((value, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const zero = y(0).toFixed(1);
  return (
    <div style={{ display: "flex", flexDirection: "column", padding: "16px 0 18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 18, color: C.dim, marginBottom: 8 }}>
        <span>{spark.caption}</span>
        <span style={{ fontFamily: MONO }}>{spark.range}</span>
      </div>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <path d={`M${pad},${zero} L${width - pad},${zero}`} stroke="rgba(255,255,255,0.22)" strokeWidth={1.5} strokeDasharray="4 6" fill="none" />
        <path d={path} stroke={C.text} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" fill="none" />
      </svg>
    </div>
  );
}

function Headline({ text, size, maxWidth, highlight }: { text: string; size: number; maxWidth: number; highlight?: string }) {
  const marked = new Set(highlight ? highlight.split(" ") : []);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", maxWidth, fontSize: size, fontWeight: 600, letterSpacing: -size * 0.035, lineHeight: 1.08 }}>
      {text.split(" ").map((word, index) => (
        <span key={index} style={{ color: marked.has(word.replace(/[,.]/g, "")) ? C.tok : C.text, marginRight: size * 0.22 }}>
          {word}
        </span>
      ))}
    </div>
  );
}

function Bullets({ bullets }: { bullets: string[] }) {
  return (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
      {bullets.map((bullet) => (
        <div
          key={bullet}
          style={{ display: "flex", alignItems: "center", gap: 12, height: 50, padding: "0 20px", borderRadius: 999, border: `1px solid ${C.hair2}`, background: C.panel, fontSize: 21, color: C.text }}
        >
          <div style={{ display: "flex", width: 10, height: 10, borderRadius: 999, border: `2px solid ${C.tok}` }} />
          {bullet}
        </div>
      ))}
    </div>
  );
}

function GapLine({ gap, size }: { gap: GapValue; size: number }) {
  const color = toneColor(gap.tone);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      {gap.arrow && <Arrow direction={gap.arrow} size={size * 0.62} color={color} />}
      <div style={{ display: "flex", fontFamily: MONO, fontSize: size, fontWeight: 500, color }}>{gap.text}</div>
    </div>
  );
}

function StripCard({ item, logo }: { item: StripItem; logo: ResolvedLogo }) {
  const line = (label: string, value: string, color: string) => (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div style={{ display: "flex", fontSize: 18, color: C.dim }}>{label}</div>
      <div style={{ display: "flex", fontFamily: MONO, fontSize: 22, color }}>{value}</div>
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 10, padding: "16px 20px", background: C.panel, border: `1px solid ${C.hair}`, borderRadius: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <LogoDisc logo={logo} size={36} />
        <div style={{ display: "flex", fontSize: 24, fontWeight: 600, color: C.text }}>{item.ticker}</div>
      </div>
      {line("Token", item.token, C.tok)}
      {line("Real", item.real, C.text)}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 10, borderTop: `1px solid ${C.hair}` }}>
        <div style={{ display: "flex", fontSize: 18, color: C.dim }}>Gap</div>
        <GapLine gap={item.gap} size={22} />
      </div>
    </div>
  );
}

function BrandBody({ content, logos }: { content: CardContent; logos: ResolvedLogo[] }) {
  if (!content.strip) {
    return (
      <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between", paddingTop: 44 }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <Headline text={content.title} size={64} maxWidth={1072} highlight="tokenized stock" />
          <div style={{ display: "flex", fontSize: 26, color: C.muted, marginTop: 22, maxWidth: 1072 }}>{content.subtitle}</div>
        </div>
        {content.bullets && <Bullets bullets={content.bullets} />}
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between", paddingTop: 34 }}>
      <Headline text={content.title} size={56} maxWidth={1000} highlight="tokenized stock" />
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 20, color: C.muted }}>
          <span>{content.strip.caption}</span>
          <span>Token vs real share</span>
        </div>
        <div style={{ display: "flex", gap: 16 }}>
          {content.strip.items.map((item, index) => (
            <StripCard key={item.ticker} item={item} logo={logos[index]} />
          ))}
        </div>
      </div>
    </div>
  );
}

function CompanyHeader({ content, logo }: { content: CardContent; logo: ResolvedLogo }) {
  const company = content.company!;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 26 }}>
      <LogoDisc logo={logo} size={92} />
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", maxWidth: 940, fontSize: 54, fontWeight: 600, letterSpacing: -1.8, lineHeight: 1.05, color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {company.name}
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          {company.tags.map((tag, index) => (
            <Pill key={tag} mono={index === 0 && !content.cta} color={index === 0 ? C.text : C.muted}>
              {tag}
            </Pill>
          ))}
        </div>
      </div>
    </div>
  );
}

function CompanyBody({ content, logo }: { content: CardContent; logo: ResolvedLogo }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingTop: 34 }}>
      <CompanyHeader content={content} logo={logo} />
      <div style={{ display: "flex", flex: 1, alignItems: "flex-end", justifyContent: "space-between", gap: 40 }}>
        {content.value && <BigValue value={content.value} size={content.value.text.length > 7 ? 96 : 110} />}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 16 }}>
          {content.rows.length > 0 && (
            <Rows rows={content.rows} width={470}>
              {content.spark && <Spark spark={content.spark} width={412} />}
            </Rows>
          )}
          {content.cta && (
            <div style={{ display: "flex", alignItems: "center", gap: 12, height: 58, padding: "0 30px", borderRadius: 999, background: "#ffffff", color: "#000000", fontSize: 24, fontWeight: 600 }}>
              {content.cta}
              <svg width={20} height={20} viewBox="0 0 20 20">
                <path d="M4 10 H16 M11 5 L16 10 L11 15" stroke="#000000" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </svg>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatBody({ content }: { content: CardContent }) {
  const value = content.value!;
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingTop: 36 }}>
      <Headline text={content.title} size={50} maxWidth={960} />
      <div style={{ display: "flex", fontSize: 25, color: C.muted, marginTop: 12 }}>{content.subtitle}</div>
      <div style={{ display: "flex", flex: 1, alignItems: "flex-end", justifyContent: "space-between", gap: 40 }}>
        <BigValue value={value} size={value.text.length > 6 ? 100 : 116} />
        {content.rows.length > 0 ? <Rows rows={content.rows} width={470} /> : content.bullets && <BulletColumn bullets={content.bullets} />}
      </div>
    </div>
  );
}

function BulletColumn({ bullets }: { bullets: string[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-end" }}>
      {bullets.map((bullet) => (
        <div key={bullet} style={{ display: "flex", alignItems: "center", gap: 12, height: 48, padding: "0 20px", borderRadius: 999, border: `1px solid ${C.hair2}`, background: C.panel, fontSize: 21, color: C.text }}>
          <div style={{ display: "flex", width: 10, height: 10, borderRadius: 999, border: `2px solid ${C.tok}` }} />
          {bullet}
        </div>
      ))}
    </div>
  );
}

function FeatureBody({ content }: { content: CardContent }) {
  return (
    <div style={{ display: "flex", flex: 1, flexDirection: "column", justifyContent: "space-between", paddingTop: 44 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 40 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <Headline text={content.title} size={64} maxWidth={860} />
          <div style={{ display: "flex", fontSize: 27, color: C.muted, marginTop: 20, maxWidth: 820 }}>{content.subtitle}</div>
        </div>
        <div style={{ display: "flex", paddingTop: 14, opacity: 0.9 }}>
          <Mark size={120} />
        </div>
      </div>
      {content.bullets && <Bullets bullets={content.bullets} />}
    </div>
  );
}

function Frame({ content, children }: { content: CardContent; children: ReactNode }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: C.bg, color: C.text, padding: "48px 64px 40px", fontFamily: SANS }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: 44 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <Mark size={28} />
          <div style={{ display: "flex", fontSize: 32, fontWeight: 600, letterSpacing: -1 }}>Parallax</div>
        </div>
        <Pill>{content.kicker}</Pill>
      </div>
      {children}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 30, paddingTop: 20, borderTop: `1px solid ${C.hair}`, fontSize: 18, color: C.dim }}>
        <span>{content.source ?? "Tokenized stocks on Solana, against the real share"}</span>
        <div style={{ display: "flex", gap: 18 }}>
          {content.stamp && <span style={{ fontFamily: MONO }}>{content.stamp}</span>}
          <span style={{ color: C.muted }}>{siteHost()}</span>
        </div>
      </div>
    </div>
  );
}

function Body({ content, logos }: { content: CardContent; logos: ResolvedLogo[] }) {
  if (content.title === BRAND_HEADLINE) return <BrandBody content={content} logos={logos} />;
  if (content.company) return <CompanyBody content={content} logo={logos[0]} />;
  if (content.value) return <StatBody content={content} />;
  return <FeatureBody content={content} />;
}

export async function renderCard(content: CardContent): Promise<ImageResponse> {
  const wanted = content.company ? [content.company.logo] : (content.strip?.items.map((item) => item.logo) ?? []);
  const [fonts, logos] = await Promise.all([cardFonts(), Promise.all(wanted.map(resolveLogo))]);
  MONO = hasMonoFont(fonts) ? "Geist Mono" : SANS;
  return new ImageResponse(
    (
      <Frame content={content}>
        <Body content={content} logos={logos} />
      </Frame>
    ),
    { ...CARD_SIZE, fonts: fonts.length > 0 ? fonts : undefined, headers: { "cache-control": CACHE_CONTROL } },
  );
}

export async function cardFrom(build: () => Promise<CardContent | null>, fallback: CardContent, timeoutMs = DATA_TIMEOUT_MS): Promise<ImageResponse> {
  const content = await withTimeout(build(), timeoutMs);
  return renderCard(content ?? fallback);
}
