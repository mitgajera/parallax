"use client";

import Link from "next/link";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import "./trade.css";

export default function TradeError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <TopBar title="Trade" crumbs={[["Markets", "/markets"]]} />
      <div className="td">
        <div className="wrap">
          <section className="panel nf" role="alert">
            <b>The trade ticket failed to render</b>
            <span className="na">Nothing was signed or sent.</span>
            <div className="nf-a">
              <button type="button" className="btn pri" onClick={() => retry()}>
                Try again
              </button>
              <Link className="btn" href="/markets">
                Back to Markets
              </Link>
            </div>
          </section>
        </div>
      </div>
      <PageKeysFoot />
    </>
  );
}
