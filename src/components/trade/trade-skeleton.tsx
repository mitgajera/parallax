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
        <div className="grid2">
          <div className="panel tkt">
            <span className="sk" style={{ height: 56 }} />
            <span className="sk" style={{ height: 42 }} />
            <span className="sk" style={{ height: 56 }} />
            <span className="sk" style={{ height: 160 }} />
            <span className="sk" style={{ height: 48 }} />
          </div>
          <div className="side2">
            <div className="panel cx2">
              <span className="sk" style={{ height: 220 }} />
            </div>
            <div className="panel cx2">
              <span className="sk" style={{ height: 260 }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
