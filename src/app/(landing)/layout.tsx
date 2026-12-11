import { Caveat, Geist } from "next/font/google";
import type { ReactNode } from "react";
import "./landing.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"], display: "swap" });
const caveat = Caveat({ variable: "--font-caveat", subsets: ["latin"], weight: "600", display: "swap" });

export default function LandingLayout({ children }: { children: ReactNode }) {
  return <div className={`${geist.variable} ${caveat.variable} flex flex-1 flex-col`}>{children}</div>;
}
