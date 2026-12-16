import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter, Shippori_Mincho } from "next/font/google";
import type { ReactNode } from "react";
import Header from "@/components/Header";
import "./globals.css";

const editorialSerif = Shippori_Mincho({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-editorial-serif", display: "swap" });
const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-ui-sans", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-code-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Pilot Review",
  description: "Synthetic-Data Prototype: governed AI-assisted Assurance of Learning review.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${editorialSerif.variable} ${inter.variable} ${mono.variable}`}>
      <body className="min-h-screen bg-paper-100 font-sans text-ink-800 antialiased selection:bg-indigo-50 selection:text-ink-950">
        <Header />
        <main>{children}</main>
        <footer className="mx-auto max-w-[1240px] px-6 pb-10 pt-6 font-mono text-[11px] text-ink-400">
          Synthetic-Data Prototype · Ledger: Tamper-Evident (Application-Level Hash Chain + DB Triggers)
        </footer>
      </body>
    </html>
  );
}
