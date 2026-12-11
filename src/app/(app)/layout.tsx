import { Suspense, type ReactNode } from "react";
import { MobileTabBar } from "@/components/nav-links";
import { ProvenanceFooter } from "@/components/provenance-footer";
import { SiteHeader } from "@/components/site-header";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col pb-20 md:pb-0">
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <ProvenanceFooter />
      <Suspense fallback={null}>
        <MobileTabBar />
      </Suspense>
    </div>
  );
}
