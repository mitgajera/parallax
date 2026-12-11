import { Suspense } from "react";
import { MobileTabBar } from "@/components/nav-links";
import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import { ProvenanceFooter } from "@/components/provenance-footer";
import { SiteHeader } from "@/components/site-header";
import { ToastProvider } from "@/components/toaster";
import { WalletProviders } from "@/components/wallet/wallet-providers";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], axes: ["opsz"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  twitter: { card: "summary_large_image" },
  title: { default: "Parallax", template: "%s · Parallax" },
  description: "See the gap between tokenized and real. Every tokenized stock on Solana, priced against the real market, honest about when the gap is tradable.",
};

export const viewport: Viewport = {
  themeColor: "#f2f2f0",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col pb-20 md:pb-0">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
        >
          Skip to content
        </a>
        <WalletProviders>
          <ToastProvider>
          <SiteHeader />
          <main id="main" className="flex-1">
            {children}
          </main>
          <ProvenanceFooter />
          <Suspense fallback={null}>
            <MobileTabBar />
          </Suspense>
          </ToastProvider>
        </WalletProviders>
      </body>
    </html>
  );
}
