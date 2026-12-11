"use client";

import Link from "next/link";
import "./opportunities.css";

export default function OpportunitiesErrorBoundary({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="op">
      <div className="table none">
        <div className="err" role="alert">
          <b>Opportunities failed to render</b>
          <span>Something went wrong while drawing the page. Try again, or go back to Markets.</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn" style={{ flex: "none", padding: "0 16px" }} onClick={() => retry()}>
              Try again
            </button>
            <Link className="lnk2" href="/markets" style={{ height: 40 }}>
              Back to Markets
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
