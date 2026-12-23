"use client";

import type { ModerationReasonInput, PublicReview, VendorReviewsResponse } from "@mealhrs/contracts";
import { EyeOff } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { ActionNotice, type ActionFailure, type ActionResult } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Status } from "@/components/ui/status";
import { AdminDialog } from "../admin-dialog";
import { Feedback } from "../operations/admin-operations";
import styles from "../operations/admin-operations.module.css";

export type HideReviewAction = (reviewId: string, input: ModerationReasonInput) => Promise<ActionResult<null>>;

/**
 * Customer reviews of one kitchen, with "hide with reason" (POST /v1/admin/reviews/:id/hide).
 * shortcut: the API has no admin-wide review list, so reviews load per kitchen; add one when volume grows.
 */
export function ReviewModerationSection({
  vendors,
  selectedVendorId,
  reviews,
  onHide,
}: Readonly<{
  vendors: readonly Readonly<{ id: string; name: string }>[];
  selectedVendorId: string | null;
  reviews: VendorReviewsResponse | null;
  onHide: HideReviewAction;
}>) {
  const [hiding, setHiding] = useState<PublicReview | null>(null);
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(() => new Set());
  const [feedback, setFeedback] = useState("");
  const selectId = useId();
  const visible = reviews?.items.filter((review) => !hiddenIds.has(review.id)) ?? [];

  return (
    <section className={styles.queue} aria-labelledby={`${selectId}-heading`}>
      <h2 id={`${selectId}-heading`} style={{ margin: 0, fontSize: "1rem" }}>Customer reviews</h2>
      <form method="get" className={styles.actions} style={{ justifyContent: "flex-start", alignItems: "end" }}>
        <div style={{ display: "grid", gap: 4 }}>
          <label htmlFor={selectId} style={{ fontSize: "0.7rem", fontWeight: 600 }}>Kitchen</label>
          <select id={selectId} name="vendor" defaultValue={selectedVendorId ?? ""}>
            <option value="" disabled>Choose a kitchen</option>
            {vendors.map((vendor) => (
              <option key={vendor.id} value={vendor.id}>{vendor.name}</option>
            ))}
          </select>
        </div>
        <Button type="submit" size="sm" variant="secondary">Show reviews</Button>
      </form>

      {selectedVendorId === null ? null : visible.length === 0 ? (
        <EmptyState title="No visible reviews" description="This kitchen has no customer reviews to moderate." />
      ) : (
        visible.map((review) => (
          <article className={styles.row} key={review.id}>
            <div>
              <div className={styles.rowMeta}>
                <Status tone={review.rating >= 3 ? "success" : "warning"}>{review.rating} / 5</Status>
                <span>{review.authorName}</span>
                <span>{new Date(review.createdAt).toLocaleDateString("en-NG")}</span>
              </div>
              <p>{review.comment || "No comment."}</p>
            </div>
            <div className={styles.actions}>
              <Button size="sm" variant="secondary" onClick={() => setHiding(review)} aria-label={`Hide review by ${review.authorName}`}>
                <EyeOff size={15} />
                Hide
              </Button>
            </div>
          </article>
        ))
      )}

      {hiding ? (
        <HideDialog
          review={hiding}
          onHide={onHide}
          onClose={() => setHiding(null)}
          onDone={() => {
            setHiddenIds((current) => new Set(current).add(hiding.id));
            setFeedback(`Review by ${hiding.authorName} is hidden from customers.`);
            setHiding(null);
          }}
        />
      ) : null}
      <Feedback text={feedback} />
    </section>
  );
}

function HideDialog({
  onClose,
  onDone,
  onHide,
  review,
}: Readonly<{ review: PublicReview; onClose: () => void; onDone: () => void; onHide: HideReviewAction }>) {
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [pending, setPending] = useState(false);
  const reasonId = useId();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reason.trim().length < 3) return setFailure({ ok: false, message: "Add a reason of at least 3 characters." });
    setPending(true);
    const result = await onHide(review.id, { reason: reason.trim() });
    setPending(false);
    if (!result.ok) return setFailure(result);
    onDone();
  };

  return (
    <AdminDialog open title={`Hide review by ${review.authorName}`} description="Hidden reviews no longer count toward the kitchen's rating." onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }} noValidate>
        <div style={{ display: "grid", gap: 6 }}>
          <label htmlFor={reasonId} style={{ fontSize: "0.74rem", fontWeight: 600 }}>Reason</label>
          <textarea id={reasonId} rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        </div>
        <ActionNotice failure={failure} />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" disabled={pending}>{pending ? "Hiding…" : "Hide review"}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
