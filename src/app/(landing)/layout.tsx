import { Caveat, Geist } from "next/font/google";
import { type ReactNode, Suspense } from "react";
import { LiveRefresh } from "@/components/board/live-refresh";
import "./landing.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"], display: "swap" });
const caveat = Caveat({ variable: "--font-caveat", subsets: ["latin"], weight: "600", display: "swap" });

export default function LandingLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`${geist.variable} ${caveat.variable} flex flex-1 flex-col`}>
      {children}
      <Suspense fallback={null}>
        <LiveRefresh />
      </Suspense>
    </div>
  );
}
