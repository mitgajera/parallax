import { TopBar, PageKeysFoot } from "@/components/app/top-bar";
import Link from "next/link";
import "./asset.css";

export default function AssetNotFound() {
  return (
    <>
      <TopBar title="Not found" crumbs={[["Markets", "/markets"]]} />
      <div className="as">
        <div className="wrap">
          <section className="panel nf">
            <b>Company not found</b>
            <span className="na">No tokenized company with this id</span>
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
