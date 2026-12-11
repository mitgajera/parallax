import Link from "next/link";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import "./trade.css";

export default function TradeNotFound() {
  return (
    <>
      <TopBar title="Not found" crumbs={[["Markets", "/markets"]]} />
      <div className="td">
        <div className="wrap">
          <section className="panel nf">
            <b>Token not found</b>
            <span className="na">This mint is not in the verified registry. Lookalikes are never traded.</span>
            <Link className="btn" href="/markets">
              Back to Markets
            </Link>
          </section>
        </div>
      </div>
      <PageKeysFoot />
    </>
  );
}
