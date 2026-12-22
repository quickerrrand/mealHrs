"use client";

import type { RefundResponse } from "@mealhrs/contracts";
import {
  formatMoney,
  ngn,
  type AdminCustomerRecord,
  type AdminDispute,
  type AdminDisputeResolution,
  type AdminModerationItem,
  type AdminOrderReview,
  type AdminVendorReview,
} from "@mealhrs/domain";
import {
  Check,
  Clock,
  Eye,
  FileCheck,
  FileWarning,
  MapPin,
  MessageSquare,
  Pause,
  Search,
  ShieldCheck,
  Undo2,
  UserCheck,
  UserRound,
  UserX,
  X,
} from "lucide-react";
import Image from "next/image";
import { useId, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { useAdminActivity } from "@/lib/admin-activity-context";
import type { ActionResult } from "../actions";
import { AdminDialog } from "../admin-dialog";
import { formatMoneyOrNA } from "@/lib/format-or-na";
import { maskAccountNumber, nairaToKobo } from "../admin-format";
import styles from "./admin-operations.module.css";

/* -------------------------------------------------------------------------- */
/* 1. VENDOR REVIEW VIEW                                                      */
/* -------------------------------------------------------------------------- */

export function VendorReviewView({ vendors: initialVendors }: Readonly<{ vendors: readonly AdminVendorReview[] }>) {
  const { vendors, approveVendor, pauseVendor, rejectVendor } = useAdminActivity();
  const [selectedVendor, setSelectedVendor] = useState<AdminVendorReview | null>(null);
  const [rejectingVendor, setRejectingVendor] = useState<AdminVendorReview | null>(null);
  const [rejectionReason, setRejectionReason] = useState("CAC registration certificate requires clearer copy");
  const [feedback, setFeedback] = useState("");

  const activeList = vendors.length > 0 ? vendors : initialVendors;

  return (
    <Page
      title="Vendor reviews"
      eyebrow="Trust and compliance"
      description="Inspect kitchen business registration, hygiene certifications, and physical kitchen setup before granting marketplace storefront visibility."
    >
      <Queue>
        {activeList.map((item) => {
          const { reviewNote, status, submittedAt, vendor, compliance, rejectionReason: savedReason } = item;
          return (
            <article className={styles.row} key={vendor.id}>
              <div>
                <div className={styles.rowMeta}>
                  <Status tone={status === "approved" ? "success" : status === "pending_review" ? "warning" : "neutral"}>
                    {status.replaceAll("_", " ")}
                  </Status>
                  <span>Submitted {submittedAt}</span>
                  {compliance ? (
                    <span style={{ color: "var(--color-green-700)", fontWeight: 500 }}>
                      <FileCheck size={13} style={{ display: "inline", verticalAlign: "middle", marginRight: 3 }} />
                      CAC: {compliance.cacNumber ?? "Not provided"}
                    </span>
                  ) : null}
                </div>
                <h2>{vendor.name}</h2>
                <p>
                  {vendor.category} · {vendor.publicArea} · {reviewNote}
                </p>
                {savedReason ? (
                  <p style={{ marginTop: 4, color: "#b91c1c", fontSize: "0.68rem" }}>
                    Reason noted: {savedReason}
                  </p>
                ) : null}
              </div>

              <div className={styles.actions}>
                <Button size="sm" variant="secondary" onClick={() => setSelectedVendor(item)}>
                  <Eye size={15} />
                  Inspect compliance
                </Button>

                {status === "pending_review" ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      approveVendor(vendor.id);
                      setFeedback(`${vendor.name} approval updated locally (preview) — not saved or published.`);
                    }}
                  >
                    <Check size={15} />
                    Approve preview
                  </Button>
                ) : null}

                {status === "paused" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      approveVendor(vendor.id);
                      setFeedback(`${vendor.name} unpause updated locally (preview) — not saved.`);
                    }}
                  >
                    <Check size={15} />
                    Unpause preview
                  </Button>
                ) : null}

                {status === "approved" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      pauseVendor(vendor.id, "Paused by administrator review");
                      setFeedback(`${vendor.name} pause updated locally (preview) — not saved.`);
                    }}
                  >
                    <Pause size={15} />
                    Pause preview
                  </Button>
                ) : null}

                {status !== "paused" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setRejectingVendor(item)}
                  >
                    <X size={15} />
                    Request changes (preview)
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </Queue>

      {/* Compliance Inspection Drawer / Modal */}
      {selectedVendor ? (
        <AdminDialog
          open
          title={`Compliance Dossier: ${selectedVendor.vendor.name}`}
          onClose={() => setSelectedVendor(null)}
        >
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div style={{ width: 64, height: 64, borderRadius: 12, overflow: "hidden", position: "relative", background: "#f3f4f6" }}>
                <Image
                  src={selectedVendor.vendor.avatarUrl || "/assets/hero-jollof.png"}
                  alt={selectedVendor.vendor.name}
                  fill
                  style={{ objectFit: "cover" }}
                />
              </div>
              <div>
                <h3 style={{ margin: "0 0 4px", fontSize: "1.05rem" }}>{selectedVendor.vendor.name}</h3>
                <span style={{ fontSize: "0.75rem", color: "var(--color-muted)" }}>
                  {selectedVendor.vendor.category} · {selectedVendor.vendor.publicArea}
                </span>
                <div style={{ marginTop: 4 }}>
                  <Status tone={selectedVendor.status === "approved" ? "success" : "warning"}>
                    {selectedVendor.status.replace("_", " ")}
                  </Status>
                </div>
              </div>
            </div>

            <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: 12, background: "#f9faf8", borderRadius: 10, fontSize: "0.74rem" }}>
              <div>
                <span style={{ color: "var(--color-muted)", display: "block" }}>CAC Business Registration</span>
                <strong>{selectedVendor.compliance?.cacNumber ?? "Not provided"}</strong>
              </div>
              <div>
                <span style={{ color: "var(--color-muted)", display: "block" }}>Lagos State Food Safety Cert</span>
                <strong>{selectedVendor.compliance?.hygieneCertNumber ?? "Not provided"}</strong>
              </div>
              <div>
                <span style={{ color: "var(--color-muted)", display: "block" }}>Physical Prep Address</span>
                <strong>{selectedVendor.compliance?.kitchenAddress ?? "Not provided"}</strong>
              </div>
              <div>
                <span style={{ color: "var(--color-muted)", display: "block" }}>Manager Contact Line</span>
                <strong>{selectedVendor.compliance?.managerPhone ?? "Not provided"}</strong>
              </div>
            </section>

            <section style={{ padding: 12, border: "1px solid var(--color-line)", borderRadius: 10, fontSize: "0.74rem" }}>
              <strong style={{ display: "block", marginBottom: 6 }}>Payout bank account (as submitted, not verified)</strong>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, color: "var(--color-ink)" }}>
                <div>Bank: <strong>{selectedVendor.compliance?.bankName ?? "Not provided"}</strong></div>
                <div>Account: <strong>{maskAccountNumber(selectedVendor.compliance?.accountNumber)}</strong></div>
                <div style={{ gridColumn: "1/-1" }}>Account Name: <strong>{selectedVendor.compliance?.accountName ?? "Not provided"}</strong></div>
              </div>
            </section>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
              <Button variant="secondary" onClick={() => setSelectedVendor(null)}>Close</Button>
              {selectedVendor.status !== "approved" ? (
                <Button
                  onClick={() => {
                    approveVendor(selectedVendor.vendor.id);
                    setSelectedVendor(null);
                    setFeedback(`${selectedVendor.vendor.name} approval updated locally (preview) — not saved or published.`);
                  }}
                >
                  <Check size={16} />
                  Approve preview
                </Button>
              ) : null}
            </div>
          </div>
        </AdminDialog>
      ) : null}

      {/* Decline / Request Changes Modal */}
      {rejectingVendor ? (
        <AdminDialog
          open
          title={`Request Compliance Changes: ${rejectingVendor.vendor.name}`}
          onClose={() => setRejectingVendor(null)}
        >
          <div style={{ display: "grid", gap: 14 }}>
            <p style={{ fontSize: "0.78rem", color: "var(--color-muted)", margin: 0 }}>
              Select the compliance item that requires correction before this kitchen can be published to customers:
            </p>

            <div style={{ display: "grid", gap: 8 }}>
              {[
                "CAC registration certificate requires clearer copy",
                "Lagos State Hygiene certificate has expired or requires renewal",
                "Residential kitchen location unverified by Lagos Health Officers",
                "Settlement bank account name does not match CAC business entity",
              ].map((reason) => (
                <label
                  key={reason}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "9px 12px",
                    border: `1px solid ${rejectionReason === reason ? "var(--color-green-700)" : "var(--color-line)"}`,
                    borderRadius: 8,
                    background: rejectionReason === reason ? "var(--color-green-050)" : "#fff",
                    fontSize: "0.75rem",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="radio"
                    name="rejection-reason"
                    checked={rejectionReason === reason}
                    onChange={() => setRejectionReason(reason)}
                  />
                  <span>{reason}</span>
                </label>
              ))}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
              <Button variant="secondary" onClick={() => setRejectingVendor(null)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  rejectVendor(rejectingVendor.vendor.id, rejectionReason);
                  setRejectingVendor(null);
                  setFeedback(`Change request for ${rejectingVendor.vendor.name} updated locally (preview) — not saved and not sent.`);
                }}
              >
                Record change request (preview)
              </Button>
            </div>
          </div>
        </AdminDialog>
      ) : null}

      <Feedback text={feedback} />
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. CUSTOMER REVIEW VIEW                                                    */
/* -------------------------------------------------------------------------- */

export function CustomerReviewView({ customers: initialCustomers }: Readonly<{ customers: readonly AdminCustomerRecord[] }>) {
  const { customers, toggleCustomerRestriction } = useAdminActivity();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "restricted">("all");
  const [selectedCustomer, setSelectedCustomer] = useState<AdminCustomerRecord | null>(null);
  const [restrictingCustomer, setRestrictingCustomer] = useState<AdminCustomerRecord | null>(null);
  const [restrictionReason, setRestrictionReason] = useState("Suspected payment chargeback fraud");
  const [feedback, setFeedback] = useState("");

  const activeList = customers.length > 0 ? customers : initialCustomers;

  const filtered = useMemo(() => {
    return activeList.filter((c) => {
      const matchesSearch =
        c.name.toLowerCase().includes(search.toLowerCase()) ||
        c.email.toLowerCase().includes(search.toLowerCase()) ||
        (c.phone && c.phone.includes(search));
      const matchesFilter = filter === "all" || c.status === filter;
      return matchesSearch && matchesFilter;
    });
  }, [activeList, search, filter]);

  return (
    <Page
      title="Customers"
      eyebrow="Account governance"
      description="Inspect customer account activity, lifetime value, delivery addresses, and security flags."
    >
      {/* Search and Filters */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "#fff", border: "1px solid var(--color-line)", borderRadius: 10, width: "min(340px, 100%)" }}>
          <Search size={15} color="var(--color-muted)" />
          <input
            type="search"
            aria-label="Search customers"
            placeholder="Search by name, email, or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ border: "none", outline: "none", width: "100%", fontSize: "0.78rem" }}
          />
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          {(["all", "active", "restricted"] as const).map((mode) => (
            <Button
              key={mode}
              size="sm"
              variant={filter === mode ? "primary" : "secondary"}
              onClick={() => setFilter(mode)}
            >
              {mode.charAt(0).toUpperCase() + mode.slice(1)}
            </Button>
          ))}
        </div>
      </div>

      <Queue>
        {filtered.map((customer) => {
          const { email, id, joinedAt, name, orderCount, status, phone, ltv, restrictionReason: savedReason } = customer;
          return (
            <article className={styles.row} key={id}>
              <div>
                <div className={styles.rowMeta}>
                  <Status tone={status === "active" ? "success" : "warning"}>{status}</Status>
                  <span>Joined {joinedAt}</span>
                  {phone ? <span>{phone}</span> : null}
                  {ltv ? (
                    <span style={{ fontWeight: 600, color: "var(--color-green-700)" }}>
                      LTV: {formatMoney(ltv)}
                    </span>
                  ) : null}
                </div>
                <h2>{name}</h2>
                <p>
                  {email} · {orderCount} orders completed
                </p>
                {savedReason ? (
                  <p style={{ marginTop: 4, color: "#b91c1c", fontSize: "0.68rem" }}>
                    Restriction note: {savedReason}
                  </p>
                ) : null}
              </div>

              <div className={styles.actions}>
                <Button size="sm" variant="secondary" onClick={() => setSelectedCustomer(customer)}>
                  <Eye size={15} />
                  Customer 360
                </Button>

                {status === "active" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setRestrictingCustomer(customer)}
                  >
                    <UserX size={15} />
                    Restrict preview
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => {
                      toggleCustomerRestriction(id);
                      setFeedback(`${name}: restore updated locally (preview) — not saved.`);
                    }}
                  >
                    <UserCheck size={15} />
                    Restore preview
                  </Button>
                )}
              </div>
            </article>
          );
        })}
      </Queue>

      {/* Customer 360 Drawer */}
      {selectedCustomer ? (
        <AdminDialog
          open
          title={`Customer Profile: ${selectedCustomer.name}`}
          onClose={() => setSelectedCustomer(null)}
        >
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <h3 style={{ margin: "0 0 4px", fontSize: "1.1rem" }}>{selectedCustomer.name}</h3>
                <span style={{ fontSize: "0.76rem", color: "var(--color-muted)" }}>{selectedCustomer.email} · {selectedCustomer.phone ?? "No phone on file"}</span>
              </div>
              <Status tone={selectedCustomer.status === "active" ? "success" : "warning"}>
                {selectedCustomer.status}
              </Status>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, padding: 12, background: "#f9faf8", borderRadius: 10, textAlign: "center" }}>
              <div>
                <span style={{ fontSize: "0.68rem", color: "var(--color-muted)", display: "block" }}>Orders</span>
                <strong style={{ fontSize: "1.1rem" }}>{selectedCustomer.orderCount}</strong>
              </div>
              <div>
                <span style={{ fontSize: "0.68rem", color: "var(--color-muted)", display: "block" }}>Lifetime Value</span>
                <strong style={{ fontSize: "1.1rem", color: "var(--color-green-700)" }}>
                  {formatMoneyOrNA(selectedCustomer.ltv)}
                </strong>
              </div>
              <div>
                <span style={{ fontSize: "0.68rem", color: "var(--color-muted)", display: "block" }}>Member Since</span>
                <strong style={{ fontSize: "0.85rem" }}>{selectedCustomer.joinedAt}</strong>
              </div>
            </div>

            <div>
              <strong style={{ fontSize: "0.76rem", display: "block", marginBottom: 6 }}>Saved Delivery Locations</strong>
              <div style={{ display: "grid", gap: 6 }}>
                {(selectedCustomer.addresses ?? []).length === 0 ? (
                  <span style={{ fontSize: "0.74rem", color: "var(--color-muted)" }}>No saved addresses.</span>
                ) : null}
                {(selectedCustomer.addresses ?? []).map((addr, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", background: "#f8f9fa", borderRadius: 8, fontSize: "0.74rem" }}>
                    <MapPin size={14} color="var(--color-muted)" />
                    <span>{addr}</span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
              <Button variant="secondary" onClick={() => setSelectedCustomer(null)}>Close</Button>
            </div>
          </div>
        </AdminDialog>
      ) : null}

      {/* Restrict Account Modal */}
      {restrictingCustomer ? (
        <AdminDialog
          open
          title={`Restrict Account: ${restrictingCustomer.name}`}
          onClose={() => setRestrictingCustomer(null)}
        >
          <div style={{ display: "grid", gap: 14 }}>
            <p style={{ fontSize: "0.78rem", color: "var(--color-muted)", margin: 0 }}>
              Specify the reason for temporarily restricting this customer&apos;s checkout privileges:
            </p>

            <div style={{ display: "grid", gap: 8 }}>
              {[
                "Suspected payment chargeback fraud",
                "Repeated false non-delivery dispute claims",
                "Reported abusive behavior toward dispatch rider",
                "Multiple bounced Paystack/OPay virtual transactions",
              ].map((reason) => (
                <label
                  key={reason}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "9px 12px",
                    border: `1px solid ${restrictionReason === reason ? "var(--color-green-700)" : "var(--color-line)"}`,
                    borderRadius: 8,
                    background: restrictionReason === reason ? "var(--color-green-050)" : "#fff",
                    fontSize: "0.75rem",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="radio"
                    name="cust-restriction-reason"
                    checked={restrictionReason === reason}
                    onChange={() => setRestrictionReason(reason)}
                  />
                  <span>{reason}</span>
                </label>
              ))}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
              <Button variant="secondary" onClick={() => setRestrictingCustomer(null)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  toggleCustomerRestriction(restrictingCustomer.id, restrictionReason);
                  setRestrictingCustomer(null);
                  setFeedback(`${restrictingCustomer.name}: restriction updated locally (preview) — not saved.`);
                }}
              >
                Record restriction (preview)
              </Button>
            </div>
          </div>
        </AdminDialog>
      ) : null}

      <Feedback text={feedback} />
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. ORDER INTERVENTION VIEW                                                 */
/* -------------------------------------------------------------------------- */

export function OrderReviewView({
  orders: initialOrders,
  onRefund,
}: Readonly<{ orders: readonly AdminOrderReview[]; onRefund: RefundAction }>) {
  const { orders, recordKitchenIntervention, addOrderPrepBuffer, recordRefundRequested, markOrderReviewed } = useAdminActivity();
  const [refunding, setRefunding] = useState<AdminOrderReview | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<AdminOrderReview | null>(null);
  const [mediatingOrder, setMediatingOrder] = useState<AdminOrderReview | null>(null);
  const [mediationNote, setMediationNote] = useState("Contacted vendor: Kitchen confirmed dispatch delay resolved.");
  const [feedback, setFeedback] = useState("");

  const activeList = orders.length > 0 ? orders : initialOrders;

  return (
    <Page
      title="Order intervention"
      eyebrow="Operational mediation"
      description="Inspect in-flight orders requiring platform intervention, mediate fulfillment delays with independent kitchens, adjust preparation buffers, or execute operational cancellations."
    >
      <Queue>
        {activeList.map((item) => {
          const { adminNote, interventionStatus, order, interventionDetails } = item;
          return (
            <article className={styles.row} key={order.id}>
              <div>
                <div className={styles.rowMeta}>
                  <Status tone={interventionStatus === "none" ? "neutral" : "warning"}>
                    {interventionStatus.replaceAll("_", " ")}
                  </Status>
                  <span>Ref: {order.reference}</span>
                  <span style={{ fontWeight: 600 }}>{formatMoney(order.total)}</span>
                  <span>{order.fulfillmentStatus.replaceAll("_", " ")}</span>
                </div>
                <h2>{order.vendorName}</h2>
                <p>
                  Fulfillment: {order.fulfillmentMode} (Vendor-fulfilled) · {adminNote ?? "No active alert"}
                </p>
                {interventionDetails?.adminActionNote ? (
                  <p style={{ marginTop: 4, color: "var(--color-green-700)", fontSize: "0.68rem" }}>
                    Latest action: {interventionDetails.adminActionNote}
                  </p>
                ) : null}
              </div>

              <div className={styles.actions}>
                <Button size="sm" variant="secondary" onClick={() => setSelectedOrder(item)}>
                  <Eye size={15} />
                  Order manifest
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    addOrderPrepBuffer(order.id, 15);
                    setFeedback(`+15m prep buffer for Order #${order.reference} updated locally (preview) — not saved.`);
                  }}
                >
                  <Clock size={15} />
                  +15m prep (preview)
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setMediatingOrder(item)}
                >
                  <MessageSquare size={15} />
                  Kitchen mediation
                </Button>

                {interventionStatus !== "none" ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      markOrderReviewed(order.id, "Reviewed and verified by operations");
                      setFeedback(`Order #${order.reference} review updated locally (preview) — not saved.`);
                    }}
                  >
                    <Check size={15} />
                    Mark reviewed (preview)
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </Queue>

      {/* Order Manifest Modal */}
      {selectedOrder ? (
        <AdminDialog
          open
          title={`Order Manifest #${selectedOrder.order.reference}`}
          onClose={() => setSelectedOrder(null)}
        >
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", padding: 12, background: "#f8f9fa", borderRadius: 10 }}>
              <div>
                <span style={{ fontSize: "0.68rem", color: "var(--color-muted)", display: "block" }}>Kitchen</span>
                <strong>{selectedOrder.order.vendorName}</strong>
              </div>
              <div style={{ textAlign: "right" }}>
                <span style={{ fontSize: "0.68rem", color: "var(--color-muted)", display: "block" }}>Order Total</span>
                <strong style={{ fontSize: "1.1rem", color: "var(--color-green-700)" }}>
                  {formatMoney(selectedOrder.order.total)}
                </strong>
              </div>
            </div>

            <div>
              <strong style={{ fontSize: "0.78rem", display: "block", marginBottom: 8 }}>Line Items Ordered</strong>
              <div style={{ display: "grid", gap: 8 }}>
                {selectedOrder.order.items.map((it) => (
                  <div key={it.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "#fff", border: "1px solid var(--color-line)", borderRadius: 8, fontSize: "0.76rem" }}>
                    <div>
                      <strong>{it.quantity}x {it.name}</strong>
                      {it.selectedOptions?.length ? (
                        <span style={{ display: "block", color: "var(--color-muted)", fontSize: "0.68rem" }}>
                          {it.selectedOptions.map((o) => `${o.name}: ${o.value}`).join(", ")}
                        </span>
                      ) : null}
                    </div>
                    <span>{formatMoney(it.unitPrice)}</span>
                  </div>
                ))}
              </div>
            </div>

            <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: 12, border: "1px solid var(--color-line)", borderRadius: 10, fontSize: "0.74rem" }}>
              <div>
                <span style={{ color: "var(--color-muted)", display: "block" }}>Fulfillment Mode</span>
                <strong>{selectedOrder.order.fulfillmentMode.toUpperCase()}</strong>
              </div>
              <div>
                <span style={{ color: "var(--color-muted)", display: "block" }}>Payment State</span>
                <strong style={{ color: "var(--color-green-700)" }}>{selectedOrder.order.paymentStatus.toUpperCase()}</strong>
              </div>
            </section>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
              <Button
                variant="secondary"
                size="sm"
                disabled={selectedOrder.order.paymentStatus !== "paid"}
                onClick={() => {
                  setRefunding(selectedOrder);
                  setSelectedOrder(null);
                }}
              >
                <Undo2 size={14} />
                Refund order…
              </Button>
              <Button variant="secondary" onClick={() => setSelectedOrder(null)}>Close</Button>
            </div>
          </div>
        </AdminDialog>
      ) : null}

      {/* Kitchen Mediation Modal */}
      {mediatingOrder ? (
        <AdminDialog
          open
          title={`Kitchen Mediation: #${mediatingOrder.order.reference}`}
          onClose={() => setMediatingOrder(null)}
        >
          <div style={{ display: "grid", gap: 14 }}>
            <p style={{ fontSize: "0.78rem", color: "var(--color-muted)", margin: 0 }}>
              Independent kitchens arrange their own deliveries or customer pickups. When delays occur, mediate with the vendor and record resolution details:
            </p>

            <div style={{ padding: "10px 12px", background: "#f8f9fa", borderRadius: 8, fontSize: "0.74rem", display: "grid", gap: 4 }}>
              <div><strong>Kitchen:</strong> {mediatingOrder.order.vendorName}</div>
              <div><strong>Fulfillment Mode:</strong> {mediatingOrder.order.fulfillmentMode.toUpperCase()}</div>
              <div><strong>Customer Reference:</strong> {mediatingOrder.order.reference}</div>
            </div>

            <div style={{ display: "grid", gap: 8 }}>
              <p style={{ fontSize: "0.75rem", fontWeight: 600, margin: 0 }}>Quick mediation notes</p>
              {[
                "Contacted vendor: Kitchen confirmed rider dispatched and en route.",
                "Contacted vendor: Kitchen requested 15-minute preparation extension.",
                "Customer and vendor aligned: Order handoff confirmed.",
                "Vendor unreachable: Order pending review for cancellation.",
              ].map((note) => (
                <button
                  type="button"
                  key={note}
                  onClick={() => setMediationNote(note)}
                  style={{
                    textAlign: "left",
                    padding: "8px 10px",
                    borderRadius: 6,
                    fontSize: "0.72rem",
                    border: `1px solid ${mediationNote === note ? "var(--color-green-700)" : "var(--color-line)"}`,
                    background: mediationNote === note ? "var(--color-green-050)" : "#fff",
                    cursor: "pointer",
                  }}
                >
                  {note}
                </button>
              ))}
            </div>

            <div style={{ display: "grid", gap: 6 }}>
              <label htmlFor="custom-mediation-note" style={{ fontSize: "0.74rem", fontWeight: 600 }}>Custom Resolution Note</label>
              <textarea
                id="custom-mediation-note"
                rows={3}
                value={mediationNote}
                onChange={(e) => setMediationNote(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px",
                  fontSize: "0.76rem",
                  border: "1px solid var(--color-line)",
                  borderRadius: 6,
                  fontFamily: "inherit",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
              <Button variant="secondary" onClick={() => setMediatingOrder(null)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  recordKitchenIntervention(mediatingOrder.order.id, mediationNote);
                  setMediatingOrder(null);
                  setFeedback(`Mediation note for Order #${mediatingOrder.order.reference} updated locally (preview) — not saved.`);
                }}
              >
                Save mediation note (preview)
              </Button>
            </div>
          </div>
        </AdminDialog>
      ) : null}

      {refunding ? (
        <RefundDialog
          orderId={refunding.order.id}
          orderLabel={`Order #${refunding.order.reference}`}
          maxNaira={refunding.order.total.amount}
          onRefund={onRefund}
          onClose={() => setRefunding(null)}
          onDone={(message) => {
            recordRefundRequested(refunding.order.id, message);
            setFeedback(message);
          }}
          onFailed={setFeedback}
        />
      ) : null}

      <Feedback text={feedback} />
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. DISPUTES VIEW                                                           */
/* -------------------------------------------------------------------------- */

export function DisputesView({
  disputes: initialDisputes,
  onRefund,
}: Readonly<{ disputes: readonly AdminDispute[]; onRefund: RefundAction }>) {
  const { disputes, resolveDispute } = useAdminActivity();
  const [selectedDispute, setSelectedDispute] = useState<AdminDispute | null>(null);
  const [refunding, setRefunding] = useState<AdminDispute | null>(null);
  const [resolutionType, setResolutionType] = useState<AdminDisputeResolution["resolutionType"]>("full_refund");
  const [feedback, setFeedback] = useState("");

  const activeList = disputes.length > 0 ? disputes : initialDisputes;

  const resolveLocally = (dispute: AdminDispute, type: "voucher" | "dismissed") => {
    resolveDispute(dispute.id, { resolutionType: type, deductionSource: "platform_goodwill", note: "Resolved locally (preview)" });
    setFeedback(`Dispute ${dispute.id} resolved locally; no refund was issued and nothing was saved.`);
  };

  return (
    <Page
      title="Disputes & resolutions"
      eyebrow="Customer trust"
      description="Review customer complaints and evidence. Refunds are sent to the MealHrs API; other resolutions are local previews."
    >
      <Queue>
        {activeList.map((dispute) => {
          const { customerName, id, openedAt, orderId, status, topic, claimDetails, resolution } = dispute;
          return (
            <article className={styles.row} key={id}>
              <div>
                <div className={styles.rowMeta}>
                  <Status tone={status === "resolved" ? "success" : "warning"}>
                    {status.replaceAll("_", " ")}
                  </Status>
                  <span>Opened {openedAt}</span>
                  <span>Order Ref: {orderId}</span>
                </div>
                <h2>{topic}</h2>
                <p>
                  Claim by {customerName} · {claimDetails ?? "No claim details provided."}
                </p>
                {resolution ? (
                  <p style={{ marginTop: 4, color: "var(--color-green-700)", fontSize: "0.68rem" }}>
                    Resolution: {resolution.resolutionType.replace("_", " ")}
                    {resolution.note ? ` · ${resolution.note}` : ""}
                  </p>
                ) : null}
              </div>

              <div className={styles.actions}>
                <Button size="sm" variant="secondary" onClick={() => setSelectedDispute(dispute)}>
                  <Eye size={15} />
                  Inspect claim & evidence
                </Button>

                {status !== "resolved" ? (
                  <Button size="sm" variant="secondary" onClick={() => resolveLocally(dispute, "dismissed")}>
                    <Check size={15} />
                    Resolve preview
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </Queue>

      {selectedDispute ? (
        <AdminDialog open title={`Dispute Review: ${selectedDispute.topic}`} onClose={() => setSelectedDispute(null)}>
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ padding: 12, background: "#fef2f2", border: "1px solid #fee2e2", borderRadius: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <strong style={{ fontSize: "0.78rem", color: "#991b1b" }}>Customer Claim: {selectedDispute.customerName}</strong>
                <span style={{ fontSize: "0.68rem", color: "#b91c1c" }}>Order #{selectedDispute.orderId}</span>
              </div>
              <p style={{ margin: 0, fontSize: "0.74rem", color: "#7f1d1d" }}>
                {selectedDispute.claimDetails ?? "No claim details provided."}
              </p>
            </div>

            {selectedDispute.evidenceImageUrl ? (
              <div>
                <strong style={{ fontSize: "0.74rem", display: "block", marginBottom: 6 }}>Submitted Photographic Evidence</strong>
                <div style={{ position: "relative", width: "100%", height: 160, borderRadius: 10, overflow: "hidden", background: "#f3f4f6" }}>
                  <Image src={selectedDispute.evidenceImageUrl} alt="Customer evidence photo" fill style={{ objectFit: "cover" }} />
                </div>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: "0.74rem", color: "var(--color-muted)" }}>No photo evidence submitted.</p>
            )}

            {selectedDispute.status !== "resolved" ? (
              <fieldset style={{ display: "grid", gap: 8, margin: 0, padding: 0, border: 0 }}>
                <legend style={{ fontSize: "0.74rem", fontWeight: 600, marginBottom: 8 }}>Resolution</legend>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {resolutionOptions.map((res) => (
                    <label
                      key={res.id}
                      style={{
                        padding: "8px 10px",
                        border: `1px solid ${resolutionType === res.id ? "var(--color-green-700)" : "var(--color-line)"}`,
                        borderRadius: 8,
                        background: resolutionType === res.id ? "var(--color-green-050)" : "#fff",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="radio"
                        name="resolution-type"
                        checked={resolutionType === res.id}
                        onChange={() => setResolutionType(res.id)}
                      />
                      <strong style={{ display: "block", fontSize: "0.72rem", marginTop: 2 }}>{res.label}</strong>
                      <span style={{ fontSize: "0.62rem", color: "var(--color-muted)" }}>{res.desc}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
              <Button variant="secondary" onClick={() => setSelectedDispute(null)}>Close</Button>
              {selectedDispute.status !== "resolved" ? (
                <Button
                  onClick={() => {
                    if (resolutionType === "full_refund" || resolutionType === "partial_refund") {
                      setRefunding(selectedDispute);
                    } else {
                      resolveLocally(selectedDispute, resolutionType);
                    }
                    setSelectedDispute(null);
                  }}
                >
                  <Check size={16} />
                  {resolutionType === "full_refund" || resolutionType === "partial_refund" ? "Continue to refund…" : "Resolve preview"}
                </Button>
              ) : null}
            </div>
          </div>
        </AdminDialog>
      ) : null}

      {refunding ? (
        <RefundDialog
          orderId={refunding.orderId}
          orderLabel={`Order #${refunding.orderId}`}
          initialMode={resolutionType === "partial_refund" ? "partial" : "full"}
          onRefund={onRefund}
          onClose={() => setRefunding(null)}
          onDone={(message) => {
            resolveDispute(refunding.id, {
              resolutionType: resolutionType === "partial_refund" ? "partial_refund" : "full_refund",
              deductionSource: "platform_goodwill",
              note: message,
            });
            setFeedback(message);
          }}
          onFailed={setFeedback}
        />
      ) : null}

      <Feedback text={feedback} />
    </Page>
  );
}

const resolutionOptions: readonly Readonly<{ id: AdminDisputeResolution["resolutionType"]; label: string; desc: string }>[] = [
  { id: "full_refund", label: "Full refund", desc: "Sent to the MealHrs API" },
  { id: "partial_refund", label: "Partial refund", desc: "Sent to the MealHrs API" },
  { id: "voucher", label: "Apology voucher (preview)", desc: "Not available yet; resolves locally" },
  { id: "dismissed", label: "Dismiss claim (preview)", desc: "Resolves locally; not saved" },
];

/* -------------------------------------------------------------------------- */
/* REFUND CONFIRMATION (POST /v1/admin/orders/:id/refund)                     */
/* -------------------------------------------------------------------------- */

export type RefundAction = (
  orderId: string,
  input: Readonly<{ amountKobo?: number; reason: string; idempotencyKey: string }>,
) => Promise<ActionResult<RefundResponse["refund"]>>;

export function RefundDialog({
  initialMode = "full",
  maxNaira,
  onClose,
  onDone,
  onFailed,
  onRefund,
  orderId,
  orderLabel,
}: Readonly<{
  initialMode?: "full" | "partial";
  maxNaira?: number | undefined;
  onClose: () => void;
  onDone: (message: string) => void;
  onFailed: (message: string) => void;
  onRefund: RefundAction;
  orderId: string;
  orderLabel: string;
}>) {
  // One key per dialog: retrying the same refund can never pay out twice.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [mode, setMode] = useState(initialMode);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const amountId = useId();
  const reasonId = useId();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const naira = Number(amount);
    if (reason.trim().length < 3) return setError("Add a refund reason of at least 3 characters.");
    if (mode === "partial" && (!Number.isInteger(naira) || naira <= 0 || (maxNaira !== undefined && naira > maxNaira))) {
      return setError(maxNaira !== undefined ? `Enter a whole naira amount between 1 and ${maxNaira}.` : "Enter a whole naira amount above 0.");
    }
    setError("");
    setPending(true);
    const result = await onRefund(orderId, {
      reason: reason.trim(),
      idempotencyKey,
      ...(mode === "partial" ? { amountKobo: nairaToKobo(naira) } : {}),
    });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      onFailed(`Refund for ${orderLabel} was not sent: ${result.message}`);
      return;
    }
    onDone(`Refund ${result.data.status} for ${orderLabel} (${formatMoney(ngn(result.data.amountKobo / 100))}).`);
    onClose();
  };

  return (
    <AdminDialog
      open
      title={`Refund ${orderLabel}`}
      description="This sends a refund request to MealHrs. It cannot be undone once processed."
      onClose={onClose}
    >
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }} noValidate>
        <fieldset style={{ display: "flex", gap: 14, margin: 0, padding: 0, border: 0, fontSize: "0.75rem" }}>
          <legend className="sr-only">Refund amount</legend>
          <label>
            <input type="radio" name="refund-mode" checked={mode === "full"} onChange={() => setMode("full")} /> Full refund
          </label>
          <label>
            <input type="radio" name="refund-mode" checked={mode === "partial"} onChange={() => setMode("partial")} /> Partial refund
          </label>
        </fieldset>
        {mode === "partial" ? (
          <div style={{ display: "grid", gap: 6 }}>
            <label htmlFor={amountId} style={{ fontSize: "0.74rem", fontWeight: 600 }}>Amount (₦)</label>
            <input id={amountId} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
        ) : null}
        <div style={{ display: "grid", gap: 6 }}>
          <label htmlFor={reasonId} style={{ fontSize: "0.74rem", fontWeight: 600 }}>Reason</label>
          <textarea id={reasonId} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" disabled={pending}>
            {pending ? "Sending refund…" : "Confirm refund"}
          </Button>
        </div>
      </form>
    </AdminDialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. MODERATION VIEW                                                         */
/* -------------------------------------------------------------------------- */

export function ModerationView({ items: initialItems }: Readonly<{ items: readonly AdminModerationItem[] }>) {
  const { moderationItems, allowModerationItem, flagModerationItem } = useAdminActivity();
  const [tab, setTab] = useState<"all" | "dish" | "meal_drop" | "post" | "review">("all");
  const [flaggingItem, setFlaggingItem] = useState<AdminModerationItem | null>(null);
  const [flagReasonTag, setFlagReasonTag] = useState("Misleading meal photography");
  const [feedback, setFeedback] = useState("");

  const activeList = moderationItems.length > 0 ? moderationItems : initialItems;

  const filtered = useMemo(() => {
    if (tab === "all") return activeList;
    return activeList.filter((item) => item.kind === tab);
  }, [activeList, tab]);

  return (
    <Page
      title="Content & reels moderation"
      eyebrow="Marketplace safety"
      description="Review dish photos, scheduled Meal Drop banners, video Reels, and customer storefront reviews before or after publication."
    >
      {/* Category Tabs */}
      <div style={{ display: "flex", gap: 6, marginBottom: 12, overflowX: "auto" }}>
        {[
          { id: "all", label: "All Items" },
          { id: "dish", label: "Dishes" },
          { id: "meal_drop", label: "Meal Drops" },
          { id: "post", label: "Reels / Posts" },
          { id: "review", label: "Customer Reviews" },
        ].map((t) => (
          <Button
            key={t.id}
            size="sm"
            variant={tab === t.id ? "primary" : "secondary"}
            onClick={() => setTab(t.id as typeof tab)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      <Queue>
        {filtered.map((item) => {
          const { id, kind, reason, status, title, vendorName, mediaUrl, reviewComment, flagReasonTag: savedTag } = item;
          return (
            <article className={styles.row} key={id}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
                {mediaUrl ? (
                  <div style={{ position: "relative", width: 68, height: 68, borderRadius: 10, overflow: "hidden", flexShrink: 0, background: "#f3f4f6" }}>
                    <Image src={mediaUrl} alt={title} fill style={{ objectFit: "cover" }} />
                  </div>
                ) : (
                  <div style={{ width: 68, height: 68, borderRadius: 10, background: "#f3f4f6", display: "grid", placeItems: "center", flexShrink: 0 }}>
                    <MessageSquare size={24} color="var(--color-muted)" />
                  </div>
                )}

                <div>
                  <div className={styles.rowMeta}>
                    <Status tone={status === "visible" ? "success" : status === "flagged" ? "danger" : "warning"}>
                      {status.replaceAll("_", " ")}
                    </Status>
                    <span style={{ textTransform: "uppercase", fontWeight: 600 }}>{kind.replaceAll("_", " ")}</span>
                    <span>{vendorName}</span>
                  </div>
                  <h2>{title}</h2>
                  {reviewComment ? (
                    <p style={{ fontStyle: "italic", color: "var(--color-ink)", marginTop: 2 }}>
                      &ldquo;{reviewComment}&rdquo;
                    </p>
                  ) : null}
                  <p>{reason ? `Flag notice: ${reason}` : "Marketplace submission awaiting check"}</p>
                  {savedTag ? (
                    <p style={{ color: "#b91c1c", marginTop: 2, fontSize: "0.68rem" }}>
                      Tag: {savedTag}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className={styles.actions}>
                <Button
                  size="sm"
                  onClick={() => {
                    allowModerationItem(id);
                    setFeedback(`${title}: visibility updated locally (preview) — not saved.`);
                  }}
                >
                  <ShieldCheck size={15} />
                  Allow (preview)
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setFlaggingItem(item)}
                >
                  <FileWarning size={15} />
                  Flag (preview)
                </Button>
              </div>
            </article>
          );
        })}
      </Queue>

      {/* Flag Content Dialog */}
      {flaggingItem ? (
        <AdminDialog
          open
          title={`Flag Content: ${flaggingItem.title}`}
          onClose={() => setFlaggingItem(null)}
        >
          <div style={{ display: "grid", gap: 14 }}>
            <p style={{ fontSize: "0.78rem", color: "var(--color-muted)", margin: 0 }}>
              Tag the specific violation before hiding this item from customer feeds:
            </p>

            <div style={{ display: "grid", gap: 8 }}>
              {[
                "Misleading meal photography or stolen assets",
                "Unapproved alcohol / prohibited consumable item",
                "Inappropriate caption or offensive profanity",
                "Low video/image resolution under quality bar",
              ].map((reason) => (
                <label
                  key={reason}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "9px 12px",
                    border: `1px solid ${flagReasonTag === reason ? "var(--color-green-700)" : "var(--color-line)"}`,
                    borderRadius: 8,
                    background: flagReasonTag === reason ? "var(--color-green-050)" : "#fff",
                    fontSize: "0.75rem",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="radio"
                    name="flag-reason-tag"
                    checked={flagReasonTag === reason}
                    onChange={() => setFlagReasonTag(reason)}
                  />
                  <span>{reason}</span>
                </label>
              ))}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
              <Button variant="secondary" onClick={() => setFlaggingItem(null)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  flagModerationItem(flaggingItem.id, flagReasonTag);
                  setFlaggingItem(null);
                  setFeedback(`${flaggingItem.title}: flag updated locally (preview) — not saved; nothing was hidden.`);
                }}
              >
                Record flag (preview)
              </Button>
            </div>
          </div>
        </AdminDialog>
      ) : null}

      <Feedback text={feedback} />
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* REUSABLE ADMIN UI PRIMITIVES                                               */
/* -------------------------------------------------------------------------- */

function Page({
  children,
  description,
  eyebrow,
  title,
}: Readonly<{ children: React.ReactNode; description: string; eyebrow: string; title: string }>) {
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <p>{eyebrow}</p>
        <h1>{title}</h1>
        <span>{description}</span>
      </header>
      {children}
    </div>
  );
}

function Queue({ children }: Readonly<{ children: React.ReactNode }>) {
  return <section className={styles.queue}>{children}</section>;
}

function Feedback({ text }: Readonly<{ text: string }>) {
  if (!text) return null;
  return (
    <p className={styles.feedback} role="status">
      <UserRound size={15} />
      {text}
    </p>
  );
}
