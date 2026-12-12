import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#000000" }}>
        <div style={{ display: "flex", position: "relative", width: 126, height: 84 }}>
          <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: 84, height: 84, borderRadius: 999, background: "#f4f4f7" }} />
          <div style={{ display: "flex", position: "absolute", left: 42, top: 0, width: 84, height: 84, borderRadius: 999, border: "11px solid #9a8aff", background: "rgba(154,138,255,0.18)" }} />
        </div>
      </div>
    ),
    size,
  );
}
