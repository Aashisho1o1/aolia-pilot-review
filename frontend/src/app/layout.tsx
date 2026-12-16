import type { Metadata } from "next";
import type { ReactNode } from "react";
import { StepFooter } from "@/components/Flow";
import Header from "@/components/Header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pilot Review",
  description: "Synthetic-Data Prototype: governed AI-assisted Assurance of Learning review.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Header />
        <main className="mx-auto max-w-[1400px] px-6 py-8">
          {children}
          <StepFooter />
        </main>
        <footer className="mx-auto max-w-[1400px] px-6 pb-8 text-[11px] tracking-wide text-slate-400">
          Synthetic-Data Prototype · Ledger: Tamper-Evident (Application-Level Hash Chain + DB Triggers)
        </footer>
      </body>
    </html>
  );
}
