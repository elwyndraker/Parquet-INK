import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { GooDefs } from "@/components/Goo";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { PreviewBar } from "@/components/PreviewBar";
import { BRAND as NAME } from "@/lib/brand";
import { SITE_URL } from "@/lib/config";

const sans = localFont({ src: "./jakarta.woff2", weight: "200 800", variable: "--font-sans", display: "swap" });
const mono = localFont({ src: "./mono.woff2", weight: "100 800", variable: "--font-mono", display: "swap" });

const PREPAINT = `try {
  const root = document.documentElement;
  if (localStorage.getItem("pq-theme") === "light") root.dataset.theme = "light";
} catch {}`;

const DESCRIPTION = "Launch a coin on Ink. Its trading fees fill a pot that pays holders in tokenized stocks, pre-IPO names, yield tokens and more.";

export const metadata: Metadata = {
  // Makes share-image and canonical URLs absolute on the live domain.
  metadataBase: new URL(SITE_URL),
  title: { default: NAME, template: `%s · ${NAME}` },
  description: DESCRIPTION,
  applicationName: NAME,
  keywords: ["Ink", "Kraken", "Krakt", "Hookit", "memecoin launchpad", "xStocks", "tokenized stocks", "stock rewards", "pre-IPO", "crypto"],
  openGraph: { type: "website", siteName: NAME, title: `${NAME} on Ink`, description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: `${NAME} on Ink`, description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#fbfaff" }, { media: "(prefers-color-scheme: dark)", color: "#0b0a0f" }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREPAINT }} />
      </head>
      <body>
        <GooDefs />
        {children}
        <ThemeSwitch />
        <PreviewBar />
      </body>
    </html>
  );
}
