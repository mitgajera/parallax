import { connection } from "next/server";
import { formatAgo } from "@/lib/format";
import { loadTokenVerdict } from "@/lib/queries/load-opportunities";
import { verdictView } from "@/lib/verdict";

const NOTE_CLASS = "hatch flex flex-col gap-1 rounded-lg border border-dashed px-4 py-3";

export async function DriftNote({ rwaId, mint }: { rwaId: string; mint: string }) {
  await connection();
  const result = await loadTokenVerdict(rwaId, mint);

  if (result.status === "error") {
    return (
      <div role="note" className={NOTE_CLASS}>
        <p className="text-sm font-medium">Market status unavailable</p>
        <p className="text-sm text-muted-foreground">We could not check whether this gap is live. Treat the quote as a plain swap.</p>
      </div>
    );
  }
  if (!result.latest) {
    return (
      <div role="note" className={NOTE_CLASS}>
        <p className="text-sm font-medium">No snapshot yet</p>
        <p className="text-sm text-muted-foreground">There is no recorded gap for this token, so there is no measured edge.</p>
      </div>
    );
  }

  const view = verdictView(result.latest);
  if (view.tradable) return null;

  return (
    <div role="note" className={NOTE_CLASS}>
      <p className="text-sm font-medium">
        <span className="text-drift">{view.label}.</span> No live edge right now.
      </p>
      <p className="text-sm text-muted-foreground">
        {view.detail} You can still swap, but the gap is not a tradable premium. Last snapshot {formatAgo(result.latest.observedAt, result.now)}.
      </p>
    </div>
  );
}
