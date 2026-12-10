import type { Metadata, Viewport } from "next";
import { Archivo, Inter, JetBrains_Mono } from "next/font/google";
import { ProvenanceFooter } from "@/components/provenance-footer";
import { SiteHeader } from "@/components/site-header";
import { WalletProviders } from "@/components/wallet/wallet-providers";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], display: "swap" });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  twitter: { card: "summary_large_image" },
  title: { default: "Parallax", template: "%s · Parallax" },
  description: "See the gap between tokenized and real. Every tokenized stock on Solana, priced against the real market, honest about when the gap is tradable.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0e0f11" },
    { media: "(prefers-color-scheme: light)", color: "#f6f4ef" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`dark ${inter.variable} ${jetbrains.variable} ${archivo.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
        >
          Skip to content
        </a>
        <WalletProviders>
          <SiteHeader />
          <main id="main" className="flex-1">
            {children}
          </main>
          <ProvenanceFooter />
        </WalletProviders>
      </body>
    </html>
  );
}
