import type { CSSProperties } from "react";
import type { LandingData } from "@/lib/queries/load-landing";
import { issuerLogo } from "./company-logo";
import { Reveal } from "./reveal";
import "./app-window.css";

function monogram(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}

function Badges({ names, copy }: { names: string[]; copy?: boolean }) {
  return names.map((name, index) => {
    const src = issuerLogo(name);
    return (
      <span key={`${copy ? "b" : "a"}${name}`} className="ib" style={{ "--dl": `-${(index * 0.7).toFixed(1)}s` } as CSSProperties} aria-hidden={copy || undefined}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        ) : (
          <span className="ib-mono" aria-hidden>
            {monogram(name)}
          </span>
        )}
        {name}
      </span>
    );
  });
}

export function IssuerStrip({ data }: { data: LandingData }) {
  if (data.issuers.length === 0) return null;
  return (
    <div className="wrap">
      <Reveal className="issuers reveal" aria-label="Issuers">
        <div className="iss">
          <div className="iss-in">
            <Badges names={data.issuers} />
            <Badges names={data.issuers} copy />
          </div>
        </div>
      </Reveal>
    </div>
  );
}
