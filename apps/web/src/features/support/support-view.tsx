import type { SupportCase } from "@mealhrs/contracts";
import { CircleHelp, ReceiptText, WalletCards } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { supportCategoryLabels, supportResolutionLabels } from "./support-cases";

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

/** `cases`: the signed-in user's cases; null when signed out; "error" when the list could not be loaded. */
function CaseList({ cases }: Readonly<{ cases: readonly SupportCase[] | null | "error" }>) {
  if (cases === null) return <p><Link href="/auth?next=/support">Sign in</Link> to see your support cases.</p>;
  if (cases === "error") return <Notice tone="warning">We couldn&apos;t load your support cases right now. Try again in a moment.</Notice>;
  if (cases.length === 0) return <p className="commerce-hint">You haven&apos;t opened any support cases.</p>;
  return (
    <ul className="commerce-stack" aria-label="Your support cases" style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {cases.map((item) => (
        <li className="commerce-fact" key={item.id}>
          <div className="split">
            <strong>{supportCategoryLabels[item.category]}</strong>
            <Status tone={item.status === "open" ? "warning" : "neutral"}>{item.status === "open" ? "Open" : "Resolved"}</Status>
          </div>
          <small>{formatDate(item.createdAt)}{item.orderReference ? ` · Order ${item.orderReference}` : ""}</small>
          <p style={{ margin: "6px 0 0" }}>{item.message}</p>
          {item.status === "resolved" && item.resolution ? (
            <p className="commerce-hint" style={{ margin: "6px 0 0" }}>Resolution: {supportResolutionLabels[item.resolution]}{item.resolutionNote ? ` — ${item.resolutionNote}` : ""}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function SupportView({ cases }: Readonly<{ cases: readonly SupportCase[] | null | "error" }>) {
  return <div className="commerce-page"><header className="commerce-head"><p className="commerce-eyebrow">We&apos;re here to help</p><h1>Help and support</h1><p>Start with your order so the right details are included automatically.</p></header><div className="commerce-help-grid"><Link className="commerce-help" href="/support/disputes/new"><ReceiptText/><strong>Order issue</strong><span>Missing item, wrong order, late or undelivered food</span></Link><Link className="commerce-help" href="/orders"><WalletCards/><strong>Payment or refund</strong><span>Check the confirmed payment and refund status on your order</span></Link><Link className="commerce-help" href="/support/disputes/new"><CircleHelp/><strong>Food or safety concern</strong><span>Quality, allergen or food-handling concern</span></Link></div><section className="commerce-section" style={{marginTop:22}} aria-labelledby="support-cases-title"><div className="commerce-section-title"><h2 id="support-cases-title">Your support cases</h2>{cases !== null ? <Button asChild size="sm" variant="secondary"><Link href="/support/disputes/new">New case</Link></Button> : null}</div><CaseList cases={cases}/></section><section className="commerce-section" style={{marginTop:22}}><h2>Common questions</h2><details><summary>Who delivers my order?</summary><p>The food vendor arranges and fulfills delivery. MealHrs provides ordering, status and support.</p></details><details><summary>How do I track a refund?</summary><p>Your order page shows the verified refund status. A pending refund is never shown as completed. See the <Link href="/legal/refunds">refunds and cancellations</Link> page.</p></details><details><summary>Can I change an address after ordering?</summary><p>Changes are not guaranteed after the kitchen accepts the order.</p></details></section></div>;
}
