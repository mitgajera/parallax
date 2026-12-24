import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { WalletProviders } from "@/components/wallet/wallet-providers";
import { THEME_BOOT } from "@/components/app/theme-boot";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], axes: ["opsz"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  openGraph: { type: "website", siteName: "Parallax" },
  twitter: { card: "summary_large_image" },
  title: { default: "Parallax | The ultimate terminal for stocks on Solana", template: "Parallax | %s" },
  description: "The ultimate terminal for stocks on Solana. Every tokenized stock, ETF and commodity priced against the real share, honest about when a gap is tradable.",
};

export const viewport: Viewport = {
  themeColor: "#f2f2f0",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
        >
          Skip to content
        </a>
        <WalletProviders>
          {children}
        </WalletProviders>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
