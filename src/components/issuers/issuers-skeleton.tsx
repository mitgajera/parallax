export function IssuersSkeleton() {
  return (
    <div aria-busy="true">
      <p className="sr" role="status">
        Loading issuer scores
      </p>
      <div className="kpis" aria-hidden>
        {Array.from({ length: 4 }, (_, k) => (
          <div key={k} className="kpi">
            <span className="skel" style={{ width: "60%", height: 12 }} />
            <span className="skel" style={{ width: "40%", height: 24 }} />
            <span className="skel" style={{ width: "50%", height: 12 }} />
          </div>
        ))}
      </div>
      <div className="bar" aria-hidden>
        <span className="skel" style={{ width: 260, height: 36 }} />
        <span className="skel" style={{ width: 150, height: 36 }} />
      </div>
      <div className="table" aria-hidden>
        {Array.from({ length: 6 }, (_, k) => (
          <div key={k} className="skrow">
            <span className="skel" style={{ width: 30, height: 30, borderRadius: 8 }} />
            <span className="skel" style={{ width: "30%", height: 14 }} />
            <span className="skel" style={{ width: "20%", height: 8 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
