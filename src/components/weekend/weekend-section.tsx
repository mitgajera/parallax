import { connection } from "next/server";
import { Retry } from "@/components/opportunities/controls";
import { loadWeekendSignal } from "@/lib/queries/load-weekend";
import { imageForMint } from "@/lib/token-images";
import { COMMIT_VERSION, commitPath, LOCK_BEFORE_OPEN_MS } from "@/lib/weekend/commit";
import { WeekendView } from "./weekend-view";

export async function WeekendBody() {
  await connection();
  const load = await loadWeekendSignal();

  if (load.status === "error") {
    return (
      <div className="grid2">
        <section className="card hero" role="alert">
          <div className="card-h">
            <h2>Couldn&apos;t load the Weekend Signal</h2>
          </div>
          <p className="dim" style={{ marginBottom: 14 }}>
            The database did not respond. This is usually brief.
          </p>
          <Retry />
        </section>
      </div>
    );
  }

  const images: Record<string, string> = {};
  for (const weekend of load.weekends) {
    for (const row of weekend.rows) {
      const image = imageForMint(row.mint);
      if (image) images[row.mint] = image;
    }
  }

  return (
    <WeekendView
      weekends={load.weekends}
      nextClosure={load.nextClosure}
      serverNow={load.now}
      signing={Boolean(process.env.FORECAST_SIGNER_SECRET?.trim())}
      images={images}
      lockMs={LOCK_BEFORE_OPEN_MS}
      commitBase={commitPath("")}
      commitVersion={COMMIT_VERSION}
    />
  );
}

export function WeekendSkeleton() {
  return (
    <div aria-busy="true">
      <p className="sr" role="status">
        Loading the Weekend Signal
      </p>
      <div className="grid2" aria-hidden>
        <section className="card">
          <span className="sk" style={{ height: 14, width: 180 }} />
          <span className="sk" style={{ height: 30, width: "70%", marginTop: 18 }} />
          <span className="sk" style={{ height: 90, marginTop: 22 }} />
          <span className="sk" style={{ height: 58, marginTop: 14 }} />
        </section>
        <div className="col">
          <section className="card">
            <span className="sk" style={{ height: 14, width: 140 }} />
            <span className="sk" style={{ height: 36, width: 160, marginTop: 16 }} />
            <span className="sk" style={{ height: 24, marginTop: 18 }} />
          </section>
          <section className="card">
            <span className="sk" style={{ height: 14, width: 120 }} />
            <span className="sk" style={{ height: 44, marginTop: 16 }} />
          </section>
        </div>
      </div>
      <div className="grid2" style={{ marginTop: 16 }} aria-hidden>
        <section className="card">
          <span className="sk" style={{ height: 320 }} />
        </section>
        <section className="card">
          <span className="sk" style={{ height: 120 }} />
        </section>
      </div>
    </div>
  );
}
