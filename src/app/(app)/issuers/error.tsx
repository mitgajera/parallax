"use client";

import Link from "next/link";
import "./issuers.css";

export default function IssuersError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="s-iss">
      <div className="table" style={{ marginTop: 20 }}>
        <div className="empty" role="alert">
          <b className="down">Issuers failed to render</b>
          <span>Something went wrong while drawing the page. Try again, or go back to Markets.</span>
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            <button type="button" className="btn pri" onClick={() => retry()}>
              Try again
            </button>
            <Link className="btn" href="/markets">
              Back to Markets
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
