import type { ReactNode } from "react";
import Link from "next/link";

export function AssetLoadError({ retry, title = "Could not load this asset", detail = "The price database did not respond. This is usually brief." }: { retry: ReactNode; title?: string; detail?: string }) {
  return (
    <div className="as">
      <div className="wrap">
        <section className="panel nf" role="alert">
          <b>{title}</b>
          <span className="na">{detail}</span>
          <div className="nf-a">
            {retry}
            <Link className="btn" href="/markets">
              Back to Markets
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
