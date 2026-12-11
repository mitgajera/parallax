export function AssetSkeleton() {
  return (
    <div className="as" aria-busy="true">
      <span className="sr" role="status">
        Loading asset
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
        <div className="hero">
          {[0, 1, 2].map((i) => (
            <div key={i} className={i === 2 ? "hc g" : "hc"}>
              <span className="sk" style={{ width: "55%", height: 12 }} />
              <span className="sk" style={{ width: "70%", height: 32 }} />
              <span className="sk" style={{ width: "40%", height: 12 }} />
            </div>
          ))}
        </div>
        <div className="mid">
          <div className="panel ch">
            <span className="sk" style={{ width: 120, height: 16 }} />
            <span className="sk" style={{ height: 300, marginTop: 16 }} />
          </div>
          <div className="panel act">
            <span className="sk" style={{ width: "60%", height: 16 }} />
            <span className="sk" style={{ height: 40 }} />
            <span className="sk" style={{ height: 40 }} />
            <span className="sk" style={{ height: 40 }} />
          </div>
        </div>
      </div>
    </div>
  );
}
