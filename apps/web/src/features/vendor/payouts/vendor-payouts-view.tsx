import type { PayoutLine, VendorBalance } from "@mealhrs/contracts";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { koboLabel } from "../catalog/catalog-format";

/** Balance and payout lines (EG-8). `null` = the API answered feature_disabled: payouts are legal-gated (OD-1). */
export function VendorPayoutsView({ data }: Readonly<{ data: Readonly<{ balance: VendorBalance; payouts: readonly PayoutLine[] }> | null }>) {
  return (
    <div className="vendor-page">
      <header className="vendor-page-head">
        <div>
          <p className="vendor-eyebrow">Money</p>
          <h1>Balance &amp; payouts</h1>
          <p>What MealHrs owes your kitchen, from the payments ledger.</p>
        </div>
      </header>
      {data === null ? (
        <EmptyState title="Not available yet" description="Balances and payouts open once the settlement arrangement is approved. No payout has been made from this page." />
      ) : (
        <>
          <section className="vendor-metrics" aria-label="Balance">
            <article className="vendor-metric">
              <p>Available</p>
              <strong>{koboLabel(data.balance.availableKobo)}</strong>
              <small>Delivered orders not yet in a payout</small>
            </article>
            <article className="vendor-metric">
              <p>Pending</p>
              <strong>{koboLabel(data.balance.pendingKobo)}</strong>
              <small>Orders still in progress</small>
            </article>
          </section>
          <small className="vendor-muted">As of {new Date(data.balance.asOf).toLocaleString("en-NG")}</small>
          <Notice tone="info">Payout lines are drafts. No money moves until payout execution is approved.</Notice>
          {data.payouts.length === 0 ? (
            <EmptyState title="No payouts yet" description="Draft payout lines appear here when the MealHrs team prepares a batch." />
          ) : (
            <section className="card card--pad stack" aria-label="Payout lines">
              {data.payouts.map((line) => (
                <div key={line.id} className="cluster" style={{ justifyContent: "space-between" }}>
                  <span>{new Date(line.createdAt).toLocaleDateString("en-NG")}</span>
                  <strong>{koboLabel(line.amountKobo)}</strong>
                  <Status tone="neutral">Draft</Status>
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
