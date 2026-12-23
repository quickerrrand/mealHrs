"use client";

import type { AdminSupportCase, SupportCase, SupportResolveInput } from "@mealhrs/contracts";
import { Check } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { ActionNotice, type ActionFailure, type ActionResult } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Status } from "@/components/ui/status";
import { AdminDialog } from "../admin-dialog";
import { nairaToKobo } from "../admin-format";
import { Feedback, Page, Queue } from "../operations/admin-operations";
import styles from "../operations/admin-operations.module.css";

export type ResolveCaseAction = (caseId: string, input: SupportResolveInput) => Promise<ActionResult<SupportCase>>;

const CATEGORY: Record<AdminSupportCase["category"], string> = {
  payment: "Payment",
  order_issue: "Order issue",
  delivery: "Delivery",
  account: "Account",
  other: "Other",
};

const RESOLUTION: Record<SupportResolveInput["resolution"], string> = {
  refund_full: "Full refund",
  refund_partial: "Partial refund",
  no_refund: "No refund",
};

/** Customer support cases (GET /v1/admin/support/cases). Refund resolutions go through the money refund service. */
export function SupportCasesView({ cases, onResolve }: Readonly<{ cases: readonly AdminSupportCase[]; onResolve: ResolveCaseAction }>) {
  const [resolving, setResolving] = useState<AdminSupportCase | null>(null);
  const [feedback, setFeedback] = useState("");

  return (
    <Page
      title="Support cases"
      eyebrow="Customer trust"
      description="Customer problems with orders, payments and accounts. Resolutions and refunds are saved by MealHrs."
    >
      {cases.length === 0 ? (
        <EmptyState title="No support cases" description="Cases customers open will appear here." />
      ) : (
        <Queue>
          {cases.map((item) => (
            <article className={styles.row} key={item.id}>
              <div>
                <div className={styles.rowMeta}>
                  <Status tone={item.status === "resolved" ? "success" : "warning"}>{item.status === "resolved" ? "Resolved" : "Open"}</Status>
                  <span>{CATEGORY[item.category]}</span>
                  <span>Opened {new Date(item.createdAt).toLocaleString("en-NG")}</span>
                  {item.orderReference ? <span>Order {item.orderReference}</span> : null}
                </div>
                <h2>{item.customerName}</h2>
                <p>{item.message}</p>
                {item.resolution ? (
                  <p className={styles.localNote}>
                    {RESOLUTION[item.resolution]}
                    {item.resolutionNote ? ` · ${item.resolutionNote}` : ""}
                  </p>
                ) : null}
              </div>
              <div className={styles.actions}>
                {item.status === "open" ? (
                  <Button size="sm" onClick={() => setResolving(item)} aria-label={`Resolve case from ${item.customerName}`}>
                    <Check size={15} />
                    Resolve
                  </Button>
                ) : null}
              </div>
            </article>
          ))}
        </Queue>
      )}

      {resolving ? (
        <ResolveDialog
          supportCase={resolving}
          onResolve={onResolve}
          onClose={() => setResolving(null)}
          onDone={(message) => {
            setFeedback(message);
            setResolving(null);
          }}
        />
      ) : null}
      <Feedback text={feedback} />
    </Page>
  );
}

export function ResolveDialog({
  onClose,
  onDone,
  onResolve,
  supportCase,
}: Readonly<{ supportCase: AdminSupportCase; onClose: () => void; onDone: (message: string) => void; onResolve: ResolveCaseAction }>) {
  // One key per dialog open: retrying the same resolution can never refund twice.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const canRefund = supportCase.orderId !== null;
  const [resolution, setResolution] = useState<SupportResolveInput["resolution"]>(canRefund ? "refund_full" : "no_refund");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [pending, setPending] = useState(false);
  const amountId = useId();
  const noteId = useId();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const naira = Number(amount);
    if (note.trim().length < 3) return setFailure({ ok: false, message: "Add a resolution note of at least 3 characters." });
    if (resolution === "refund_partial" && (!Number.isFinite(naira) || naira <= 0)) {
      return setFailure({ ok: false, message: "Enter a refund amount above ₦0." });
    }
    setPending(true);
    const result = await onResolve(supportCase.id, {
      resolution,
      note: note.trim(),
      idempotencyKey,
      ...(resolution === "refund_partial" ? { amountKobo: nairaToKobo(naira) } : {}),
    });
    setPending(false);
    if (!result.ok) return setFailure(result);
    onDone(
      result.data.refundId
        ? `Case resolved with a ${RESOLUTION[resolution].toLowerCase()}; the refund was sent for processing.`
        : `Case resolved: ${RESOLUTION[resolution].toLowerCase()}.`,
    );
  };

  return (
    <AdminDialog
      open
      title={`Resolve case from ${supportCase.customerName}`}
      description={canRefund ? "A refund is sent to MealHrs payments and cannot be undone once processed." : "This case has no order, so it cannot be refunded."}
      onClose={onClose}
    >
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }} noValidate>
        <fieldset style={{ display: "flex", flexWrap: "wrap", gap: 14, margin: 0, padding: 0, border: 0, fontSize: "0.75rem" }}>
          <legend className="sr-only">Resolution</legend>
          {(Object.keys(RESOLUTION) as SupportResolveInput["resolution"][]).map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="resolution"
                checked={resolution === option}
                disabled={option !== "no_refund" && !canRefund}
                onChange={() => setResolution(option)}
              />{" "}
              {RESOLUTION[option]}
            </label>
          ))}
        </fieldset>
        {resolution === "refund_partial" ? (
          <div style={{ display: "grid", gap: 6 }}>
            <label htmlFor={amountId} style={{ fontSize: "0.74rem", fontWeight: 600 }}>Refund amount (₦)</label>
            <input id={amountId} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          </div>
        ) : null}
        <div style={{ display: "grid", gap: 6 }}>
          <label htmlFor={noteId} style={{ fontSize: "0.74rem", fontWeight: 600 }}>Resolution note</label>
          <textarea id={noteId} rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
        <ActionNotice failure={failure} />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={resolution === "no_refund" ? "primary" : "danger"} disabled={pending}>
            {pending ? "Saving…" : resolution === "no_refund" ? "Resolve case" : "Resolve and refund"}
          </Button>
        </div>
      </form>
    </AdminDialog>
  );
}
