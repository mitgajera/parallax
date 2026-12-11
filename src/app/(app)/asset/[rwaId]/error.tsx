"use client";

import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { AssetLoadError } from "@/components/asset/asset-load-error";
import "./asset.css";

export default function AssetError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <TopBar title="Asset" crumbs={[["Markets", "/markets"]]} />
      <AssetLoadError
        title="This asset page failed to render"
        detail="Something went wrong while drawing the page."
        retry={
          <button type="button" className="btn pri" onClick={() => retry()}>
            Try again
          </button>
        }
      />
      <PageKeysFoot />
    </>
  );
}
