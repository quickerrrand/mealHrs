"use client";

import type { VendorApplication, VendorApplicationReviewInput } from "@mealhrs/contracts";
import { Eye } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { ActionNotice, type ActionFailure, type ActionResult } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Status } from "@/components/ui/status";
import { AdminDialog } from "../admin-dialog";
import { Feedback, Page, Queue } from "../operations/admin-operations";
import styles from "../operations/admin-operations.module.css";

export type ReviewApplicationAction = (vendorId: string, input: VendorApplicationReviewInput) => Promise<ActionResult<VendorApplication>>;

const STATUS: Record<VendorApplication["status"], Readonly<{ label: string; tone: "success" | "warning" | "neutral" | "danger" }>> = {
  submitted: { label: "Awaiting review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  changes_requested: { label: "Changes requested", tone: "neutral" },
};

const DECISIONS: readonly Readonly<{ id: VendorApplicationReviewInput["decision"]; label: string }>[] = [
  { id: "approve", label: "Approve kitchen" },
  { id: "request_changes", label: "Request changes" },
  { id: "reject", label: "Reject application" },
];

/** Kitchen applications (GET /v1/admin/vendor-applications) with approve / reject / request changes. */
export function VendorApplicationsView({
  applications,
  onReview,
}: Readonly<{ applications: readonly VendorApplication[]; onReview: ReviewApplicationAction }>) {
  const [reviewing, setReviewing] = useState<VendorApplication | null>(null);
  const [feedback, setFeedback] = useState("");

  return (
    <Page
      title="Vendor applications"
      eyebrow="Trust and compliance"
      description="Review kitchen applications before they can sell. Decisions are saved and recorded in the audit log."
    >
      {applications.length === 0 ? (
        <EmptyState title="No applications" description="New kitchen applications will appear here." />
      ) : (
        <Queue>
          {applications.map((application) => {
            const status = STATUS[application.status];
            return (
              <article className={styles.row} key={application.id}>
                <div>
                  <div className={styles.rowMeta}>
                    <Status tone={status.tone}>{status.label}</Status>
                    <span>Submitted {new Date(application.submittedAt).toLocaleDateString("en-NG")}</span>
                    <span>{application.publicArea}, {application.state}</span>
                  </div>
                  <h2>{application.kitchenName}</h2>
                  <p>
                    {application.category} · applicant {application.applicant.name} · hygiene certificate{" "}
                    {application.hygieneCertNumber ? `${application.hygieneCertNumber} (${application.hygieneCertVerified ? "verified" : "not verified"})` : "not provided"} · bank{" "}
                    {application.accountNumberLast4 ? `•••• ${application.accountNumberLast4}` : "not provided"}
                  </p>
                  {application.reviewNote ? <p className={styles.localNote}>Review note: {application.reviewNote}</p> : null}
                </div>
                <div className={styles.actions}>
                  {application.status === "submitted" ? (
                    <Button size="sm" onClick={() => setReviewing(application)} aria-label={`Review ${application.kitchenName}`}>
                      <Eye size={15} />
                      Review
                    </Button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </Queue>
      )}

      {reviewing ? (
        <ReviewDialog
          application={reviewing}
          onReview={onReview}
          onClose={() => setReviewing(null)}
          onDone={(message) => {
            setFeedback(message);
            setReviewing(null);
          }}
        />
      ) : null}
      <Feedback text={feedback} />
    </Page>
  );
}

function ReviewDialog({
  application,
  onClose,
  onDone,
  onReview,
}: Readonly<{ application: VendorApplication; onClose: () => void; onDone: (message: string) => void; onReview: ReviewApplicationAction }>) {
  const [decision, setDecision] = useState<VendorApplicationReviewInput["decision"]>("approve");
  const [note, setNote] = useState("");
  const [certVerified, setCertVerified] = useState(application.hygieneCertVerified);
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [pending, setPending] = useState(false);
  const noteId = useId();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (note.trim().length < 3) {
      setFailure({ ok: false, message: "Add a note of at least 3 characters for the applicant." });
      return;
    }
    setPending(true);
    const result = await onReview(application.vendorId, { decision, note: note.trim(), hygieneCertVerified: certVerified });
    setPending(false);
    if (!result.ok) return setFailure(result);
    onDone(`${application.kitchenName}: ${STATUS[result.data.status].label.toLowerCase()}.`);
  };

  return (
    <AdminDialog open title={`Review ${application.kitchenName}`} description="The applicant sees your note." onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }} noValidate>
        <fieldset style={{ display: "grid", gap: 6, margin: 0, padding: 0, border: 0, fontSize: "0.75rem" }}>
          <legend style={{ fontWeight: 600, marginBottom: 6 }}>Decision</legend>
          {DECISIONS.map((option) => (
            <label key={option.id}>
              <input type="radio" name="decision" checked={decision === option.id} onChange={() => setDecision(option.id)} /> {option.label}
            </label>
          ))}
        </fieldset>
        <label style={{ display: "flex", gap: 8, fontSize: "0.75rem" }}>
          <input type="checkbox" checked={certVerified} onChange={(event) => setCertVerified(event.target.checked)} />
          Hygiene certificate verified
        </label>
        <div style={{ display: "grid", gap: 6 }}>
          <label htmlFor={noteId} style={{ fontSize: "0.74rem", fontWeight: 600 }}>Note</label>
          <textarea id={noteId} rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
        <ActionNotice failure={failure} />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={decision === "reject" ? "danger" : "primary"} disabled={pending}>
            {pending ? "Saving…" : "Save decision"}
          </Button>
        </div>
      </form>
    </AdminDialog>
  );
}
