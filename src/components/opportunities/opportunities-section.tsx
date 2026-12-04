import { connection } from "next/server";
import { loadOpportunities } from "@/lib/queries/load-opportunities";
import { loadMarketSessions } from "@/lib/queries/session";
import { OpportunitiesEmpty, OpportunitiesError } from "./opportunities-states";
import { OpportunityCard } from "./opportunity-card";

export async function OpportunitiesBody() {
  await connection();
  const [load, sessions] = await Promise.all([loadOpportunities(), loadMarketSessions()]);

  if (load.status === "error") return <OpportunitiesError />;
  if (load.rows.length === 0) return <OpportunitiesEmpty sessions={sessions} />;

  return (
    <section aria-labelledby="opportunities-heading" className="flex flex-col gap-4">
      <h2 id="opportunities-heading" className="sr-only">
        Current opportunities
      </h2>
      <p className="text-sm text-muted-foreground">
        <span className="num font-medium text-foreground">{load.rows.length}</span> {load.rows.length === 1 ? "opportunity" : "opportunities"}, best
        net first.
      </p>
      <ul className="grid gap-4 lg:grid-cols-2">
        {load.rows.map((opportunity) => (
          <li key={opportunity.mint} className="min-w-0">
            <OpportunityCard opportunity={opportunity} now={load.now} />
          </li>
        ))}
      </ul>
    </section>
  );
}
