"use client";

import type { CreatePayoutBatchInput, PayoutBatch } from "@mealhrs/contracts";
import { formatMoney, ngn } from "@mealhrs/domain";
import { useState } from "react";
import { ActionNotice, type ActionFailure, type ActionResult } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import styles from "../operations/admin-operations.module.css";

export type CreatePayoutBatchAction = (input: CreatePayoutBatchInput) => Promise<ActionResult<PayoutBatch>>;

/** The API's answer to POST /v1/admin/payout-batches/:id/execute until owner decision OD-1. */
export const EXECUTE_DISABLED_REASON = "Payout execution is not available until the settlement model is approved";

const kobo = (value: number) => formatMoney(ngn(value / 100));

/**
 * Draft payout batches (EG-8). `batches === null` means the API answered feature_disabled (FEATURE_PAYOUTS off).
 * Drafts move no money; execution stays disabled.
 */
export function PayoutBatchesSection({ batches, onCreate }: Readonly<{ batches: readonly PayoutBatch[] | null; onCreate: CreatePayoutBatchAction }>) {
  // Reused until a draft is created, so a retried click returns the same batch instead of a second one.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [created, setCreated] = useState("");
  const [pending, setPending] = useState(false);

  const create = async () => {
    setPending(true);
    const result = await onCreate({ idempotencyKey });
    setPending(false);
    setFailure(result.ok ? null : result);
    if (!result.ok) return;
    setCreated(`Draft batch created for ${kobo(result.data.totalKobo)} across ${result.data.lines.length} kitchens. No money was moved.`);
    setIdempotencyKey(crypto.randomUUID());
  };

  return (
    <section className={styles.queue} aria-labelledby="payout-batches-heading">
      <div className={styles.actions} style={{ justifyContent: "space-between" }}>
        <h2 id="payout-batches-heading" style={{ margin: 0, fontSize: "1rem" }}>Payout batches</h2>
        <Button size="sm" disabled={batches === null || pending} onClick={create}>
          {batches === null ? "Create draft batch: not available yet" : pending ? "Creating…" : "Create draft batch"}
        </Button>
      </div>
      {batches === null ? (
        <Notice tone="info">Not available yet: payouts are switched off until the settlement arrangement is approved.</Notice>
      ) : (
        <>
          {created ? <Notice tone="success">{created}</Notice> : null}
          <ActionNotice failure={failure} />
          {batches.length === 0 ? <EmptyState title="No payout batches" description="Draft batches are built from ledger balances." /> : null}
          {batches.map((batch) => (
            <article className={styles.row} key={batch.id}>
              <div>
                <div className={styles.rowMeta}>
                  <Status tone="neutral">Draft</Status>
                  <span>Created {new Date(batch.createdAt).toLocaleString("en-NG")}</span>
                  <span>{batch.lines.length} kitchens</span>
                </div>
                <h2>{kobo(batch.totalKobo)}</h2>
                <p>{EXECUTE_DISABLED_REASON}.</p>
              </div>
              <div className={styles.actions}>
                <Button size="sm" variant="secondary" disabled title={EXECUTE_DISABLED_REASON}>Execute payout</Button>
              </div>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
