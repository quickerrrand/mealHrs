import Link from "next/link";
import type { ReactNode } from "react";
import { Notice } from "@/components/ui/notice";

/**
 * Placeholder legal notices (C-10). No legal wording is invented here: each page lists only facts the
 * product actually implements, pending counsel-approved text.
 */
export function LegalPage({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <div className="page page--narrow">
      <div className="page-head"><div><p className="commerce-eyebrow">Legal</p><h1>{title}</h1></div></div>
      <div className="stack-lg">
        <Notice tone="warning">This page is awaiting legal counsel review. The final wording has not been published yet; the points below describe how MealHrs works today.</Notice>
        <section className="surface-section stack">{children}</section>
        <section className="surface-section stack">
          <h2>Contact</h2>
          <p>Contact details for privacy and legal requests: <strong>[placeholder — to be confirmed before launch]</strong>.</p>
        </section>
        <nav aria-label="Legal pages" className="cluster">
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
          <Link href="/legal/refunds">Refunds and cancellations</Link>
        </nav>
      </div>
    </div>
  );
}
