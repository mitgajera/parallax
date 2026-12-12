export function TradeSkeleton() {
  return (
    <div className="td" aria-busy="true">
      <span className="sr" role="status">
        Loading trade ticket
      </span>
      <div className="ah" aria-hidden>
        <div className="ah-l">
          <span className="sk" style={{ width: 36, height: 36, borderRadius: "50%" }} />
          <div className="sk-col">
            <span className="sk" style={{ width: 180, height: 20 }} />
            <span className="sk" style={{ width: 120, height: 12 }} />
          </div>
        </div>
      </div>
      <div className="wrap" aria-hidden>
        <div className="tg">
          <div className="panel sw">
            <span className="sk" style={{ height: 38 }} />
            <span className="sk" style={{ height: 132 }} />
            <span className="sk" style={{ height: 112 }} />
            <span className="sk" style={{ height: 64 }} />
            <span className="sk" style={{ height: 48 }} />
          </div>
          <div className="tg-side">
            <div className="panel ghero">
              <span className="sk" style={{ height: 120 }} />
            </div>
            <div className="panel st">
              <span className="sk" style={{ height: 140 }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
