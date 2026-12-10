import { ImageResponse } from "next/og";
import type { CardContent, CardTone } from "./content";

export const CARD_SIZE = { width: 1200, height: 630 };
export const CARD_CONTENT_TYPE = "image/png";

const COLORS = {
  background: "#f2f2f0",
  card: "#ffffff",
  border: "#e4e4e0",
  foreground: "#0a0a0a",
  muted: "#6f6f74",
  primary: "#0a0a0a",
  premium: "#c2410c",
  discount: "#1d4ed8",
  drift: "#6f6f74",
};

function toneColor(tone: CardTone | undefined): string {
  if (tone === "premium") return COLORS.premium;
  if (tone === "discount") return COLORS.discount;
  if (tone === "drift") return COLORS.drift;
  return COLORS.foreground;
}

export function renderCard(content: CardContent): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: COLORS.background,
          color: COLORS.foreground,
          padding: "56px 64px",
          fontSize: 28,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", fontSize: 34, color: COLORS.primary, letterSpacing: 1 }}>Parallax</div>
          <div style={{ display: "flex", fontSize: 24, color: COLORS.muted }}>{content.kicker}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 40 }}>
          <div style={{ display: "flex", fontSize: 52, lineHeight: 1.1 }}>{content.title}</div>
          <div style={{ display: "flex", fontSize: 26, color: COLORS.muted, marginTop: 12 }}>{content.subtitle}</div>
        </div>

        <div style={{ display: "flex", flex: 1, alignItems: "flex-end", justifyContent: "space-between", gap: 48 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 132, lineHeight: 1, color: toneColor(content.valueTone) }}>{content.value}</div>
            <div style={{ display: "flex", fontSize: 28, color: COLORS.muted, marginTop: 12 }}>{content.valueLabel}</div>
          </div>
          {content.rows.length > 0 && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 14,
                width: 560,
                padding: "24px 28px",
                background: COLORS.card,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 18,
              }}
            >
              {content.rows.map((row) => (
                <div key={row.label} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 24 }}>
                    <span style={{ color: COLORS.muted }}>{row.label}</span>
                    <span style={{ color: toneColor(row.tone) }}>{row.value}</span>
                  </div>
                  {row.bar !== undefined && (
                    <div style={{ display: "flex", height: 8, background: COLORS.border, borderRadius: 4 }}>
                      <div style={{ display: "flex", width: `${Math.max(0, Math.min(100, row.bar))}%`, background: COLORS.primary, borderRadius: 4 }} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 36, fontSize: 20, color: COLORS.muted }}>
          <span>{content.source ?? "Data by CoinGecko · Reference prices by Finnhub"}{content.stamp ? ` · ${content.stamp}` : ""}</span>
          <span>parallax-v1.vercel.app</span>
        </div>
      </div>
    ),
    { ...CARD_SIZE, headers: { "cache-control": "public, max-age=300, s-maxage=300" } },
  );
}

export function fallbackCard(kicker: string): ImageResponse {
  return renderCard({
    kicker,
    title: "See the gap between tokenized and real",
    subtitle: "Every tokenized stock on Solana, priced against the real market",
    value: "",
    valueTone: "neutral",
    valueLabel: "",
    rows: [],
    stamp: "",
  });
}
