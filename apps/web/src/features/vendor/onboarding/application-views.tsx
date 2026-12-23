"use client";

import type { VendorApplication, VendorApplicationInput } from "@mealhrs/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ActionNotice, type ActionFailure, type ActionResult } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";

type Area = Readonly<{ id: string; name: string; state: string }>;

const NUBAN = /^\d{10}$/;

/** Kitchen application (POST /v1/vendor-applications). Bank details go to the API once; only the last 4 digits come back. */
export function VendorApplicationForm({
  areas,
  previous,
  onSubmit,
}: Readonly<{
  areas: readonly Area[];
  /** Set when an admin asked for changes: the form is prefilled (except the account number) and shows their note. */
  previous: VendorApplication | null;
  onSubmit: (input: VendorApplicationInput) => Promise<ActionResult<VendorApplication>>;
}>) {
  const router = useRouter();
  const [accountNumber, setAccountNumber] = useState("");
  const [accountTouched, setAccountTouched] = useState(false);
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [pending, setPending] = useState(false);
  const accountInvalid = !NUBAN.test(accountNumber);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccountTouched(true);
    if (accountInvalid) return;
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    const optional = (key: string) => text(key) || null;
    const areaIds = form.getAll("areaIds").map(String);
    if (areaIds.length === 0) {
      setFailure({ ok: false, message: "Choose at least one area you can serve." });
      return;
    }
    setPending(true);
    const result = await onSubmit({
      kitchenName: text("kitchenName"),
      category: text("category"),
      publicArea: text("publicArea"),
      state: text("state"),
      areaIds,
      kitchenAddress: text("kitchenAddress"),
      cacNumber: optional("cacNumber"),
      bankName: text("bankName"),
      accountNumber,
      accountName: text("accountName"),
      hygieneCertNumber: optional("hygieneCertNumber"),
    });
    setPending(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    setAccountNumber("");
    router.push("/apply/status");
  };

  return (
    <form className="stack" onSubmit={submit} noValidate aria-label="Kitchen application">
      {previous?.status === "changes_requested" ? (
        <Notice tone="warning">
          <strong>Changes requested.</strong> {previous.reviewNote ?? "Update your details and submit again."} Re-enter your account number to resubmit.
        </Notice>
      ) : null}
      <div className="grid-2">
        <label className="vendor-step-field">
          <span>Kitchen name</span>
          <input name="kitchenName" required minLength={2} maxLength={80} defaultValue={previous?.kitchenName ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Food category</span>
          <input name="category" required minLength={2} maxLength={60} placeholder="e.g. Nigerian home meals" defaultValue={previous?.category ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Public area name</span>
          <input name="publicArea" required minLength={2} maxLength={80} placeholder="e.g. Ikotun, Lagos" defaultValue={previous?.publicArea ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>State</span>
          <input name="state" required minLength={2} maxLength={40} defaultValue={previous?.state ?? "Lagos"} />
        </label>
      </div>
      <label className="vendor-step-field">
        <span>Kitchen address (private; used for verification and pickup)</span>
        <input name="kitchenAddress" required minLength={5} maxLength={200} autoComplete="street-address" />
      </label>
      <fieldset className="stack" style={{ gap: 6, border: 0, padding: 0, margin: 0 }}>
        <legend style={{ fontSize: "0.66rem", fontWeight: 600, marginBottom: 6 }}>Areas you can serve</legend>
        <div className="cluster" style={{ gap: 12, fontSize: "0.72rem" }}>
          {areas.map((area) => (
            <label key={area.id} className="cluster" style={{ gap: 6 }}>
              <input type="checkbox" name="areaIds" value={area.id} defaultChecked={previous?.areaIds.includes(area.id) ?? false} />
              {area.name}, {area.state}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid-2">
        <label className="vendor-step-field">
          <span>CAC number (optional)</span>
          <input name="cacNumber" maxLength={40} defaultValue={previous?.cacNumber ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Food hygiene certificate number (optional)</span>
          <input name="hygieneCertNumber" maxLength={60} defaultValue={previous?.hygieneCertNumber ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Bank name</span>
          <input name="bankName" required minLength={2} maxLength={60} defaultValue={previous?.bankName ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Account name</span>
          <input name="accountName" required minLength={2} maxLength={80} defaultValue={previous?.accountName ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Account number (10-digit NUBAN)</span>
          <input
            name="accountNumber"
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            required
            value={accountNumber}
            aria-invalid={accountTouched && accountInvalid}
            aria-describedby="account-number-help"
            onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, "").slice(0, 10))}
            onBlur={() => setAccountTouched(true)}
          />
          <small id="account-number-help" className="vendor-muted" role={accountTouched && accountInvalid ? "alert" : undefined}>
            {accountTouched && accountInvalid ? "Enter the 10-digit NUBAN account number." : "Stored encrypted. Only the last 4 digits are ever shown again."}
          </small>
        </label>
      </div>
      <ActionNotice failure={failure} />
      <div>
        <Button type="submit" disabled={pending}>{pending ? "Submitting…" : previous ? "Resubmit application" : "Submit application"}</Button>
      </div>
    </form>
  );
}

const STATUS: Record<VendorApplication["status"], Readonly<{ label: string; tone: "success" | "warning" | "neutral" | "danger"; detail: string }>> = {
  submitted: { label: "Under review", tone: "warning", detail: "The MealHrs team is reviewing your kitchen. You can sell once it is approved." },
  approved: { label: "Approved", tone: "success", detail: "Your kitchen is approved. Set up your menu in the kitchen workspace." },
  rejected: { label: "Declined", tone: "danger", detail: "This application was declined. Contact support if you think this is a mistake." },
  changes_requested: { label: "Changes requested", tone: "warning", detail: "Update your application and submit it again." },
};

/** GET /v1/vendor-applications/mine. Bank details show only the last 4 digits. */
export function VendorApplicationStatus({ application }: Readonly<{ application: VendorApplication | null }>) {
  if (!application) {
    return (
      <div className="stack">
        <p>You have not applied to sell on MealHrs yet.</p>
        <div>
          <Button asChild>
            <Link href="/apply">Start an application</Link>
          </Button>
        </div>
      </div>
    );
  }
  const status = STATUS[application.status];
  return (
    <div className="stack">
      <div className="cluster">
        <Status tone={status.tone}>{status.label}</Status>
        <small className="vendor-muted">Submitted {new Date(application.submittedAt).toLocaleDateString("en-NG")}</small>
      </div>
      <p style={{ margin: 0 }}>{status.detail}</p>
      {application.reviewNote ? <Notice tone="info">Reviewer note: {application.reviewNote}</Notice> : null}
      <dl className="stack" style={{ gap: 6, margin: 0, fontSize: "0.74rem" }}>
        <div><dt className="vendor-muted">Kitchen</dt><dd style={{ margin: 0 }}>{application.kitchenName} · {application.category}</dd></div>
        <div><dt className="vendor-muted">Area</dt><dd style={{ margin: 0 }}>{application.publicArea}, {application.state}</dd></div>
        <div>
          <dt className="vendor-muted">Payout account</dt>
          <dd style={{ margin: 0 }}>
            {application.bankName ?? "Not provided"} · {application.accountNumberLast4 ? `•••• ${application.accountNumberLast4}` : "Not provided"}
          </dd>
        </div>
        <div>
          <dt className="vendor-muted">Hygiene certificate</dt>
          <dd style={{ margin: 0 }}>{application.hygieneCertNumber ? `${application.hygieneCertNumber} · ${application.hygieneCertVerified ? "verified" : "not verified yet"}` : "Not provided"}</dd>
        </div>
      </dl>
      {application.status === "changes_requested" ? (
        <div>
          <Button asChild>
            <Link href="/apply">Update application</Link>
          </Button>
        </div>
      ) : null}
      {application.status === "approved" ? (
        <div>
          <Button asChild>
            <Link href="/vendor">Open kitchen workspace</Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
