import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter, Shippori_Mincho } from "next/font/google";
import type { ReactNode } from "react";
import Header from "@/components/Header";
import "./globals.css";

const mincho = Shippori_Mincho({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-mincho", display: "swap" });
const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-inter", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Pilot Review",
  description: "Synthetic-Data Prototype: governed AI-assisted Assurance of Learning review.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${mincho.variable} ${inter.variable} ${mono.variable}`}>
      <body className="min-h-screen bg-washi-100 font-sans text-sumi-800 antialiased selection:bg-ai-50 selection:text-sumi-950">
        <Header />
        <main>{children}</main>
        <footer className="mx-auto max-w-[1240px] px-6 pb-10 pt-6 font-mono text-[11px] text-sumi-400">
          Synthetic-Data Prototype · Ledger: Tamper-Evident (Application-Level Hash Chain + DB Triggers)
        </footer>
      </body>
    </html>
  );
}
