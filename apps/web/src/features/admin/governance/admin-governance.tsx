"use client";

import type { PlatformStatus } from "@mealhrs/contracts";
import {
  asAreaId,
  type AdminAnalyticsPreview,
  type AdminAuditEntry,
  type AdminDeliveryZone,
  type AdminFinancePreview,
  type AdminPlatformSettings,
  type AdminRoleRecord,
} from "@mealhrs/domain";
import { Check, Download, Flame, Globe, Landmark, MapPin, Plus, Search, UserPlus, X } from "lucide-react";
import { cloneElement, isValidElement, useId, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { useAdminActivity, type AdminRoleType } from "@/lib/admin-activity-context";
import type { ActionResult } from "../actions";
import { AdminDialog } from "../admin-dialog";
import { NOT_AVAILABLE, formatCountOrNA, formatMoneyOrNA } from "@/lib/format-or-na";
import { maskAccountNumber } from "../admin-format";
import styles from "./admin-governance.module.css";

/* -------------------------------------------------------------------------- */
/* 8. REGIONAL COVERAGE & MARKETPLACE DIRECTORY                               */
/* -------------------------------------------------------------------------- */

export function AdminDeliveryView({ zones: initialZones }: Readonly<{ zones: readonly AdminDeliveryZone[] }>) {
  const {
    deliveryZones,
    toggleDeliveryZone,
    addDeliveryZone,
  } = useAdminActivity();

  const [selectedState, setSelectedState] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [newState, setNewState] = useState("Lagos");
  const [newHubName, setNewHubName] = useState("");
  const [newHubDemand, setNewHubDemand] = useState<"high" | "steady" | "low">("high");
  const [feedback, setFeedback] = useState("");

  const zones = deliveryZones.length > 0 ? deliveryZones : initialZones;

  // Derive unique states across the country
  const availableStates = useMemo(() => {
    const set = new Set<string>();
    zones.forEach((z) => set.add(z.state ?? "Lagos"));
    return Array.from(set);
  }, [zones]);

  const filteredZones = useMemo(() => {
    return zones.filter((item) => {
      const itemState = item.state ?? "Lagos";
      const matchesState = selectedState === "all" || itemState.toLowerCase() === selectedState.toLowerCase();
      const matchesSearch =
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        itemState.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesState && matchesSearch;
    });
  }, [zones, selectedState, searchQuery]);

  const totalKitchens = useMemo(
    () => zones.reduce((acc, curr) => acc + curr.activeVendors, 0),
    [zones],
  );

  const handleAddHub = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHubName.trim()) return;
    const slug = newHubName.trim().toLowerCase().replaceAll(/\s+/g, "-");
    const newZone: AdminDeliveryZone = {
      areaId: asAreaId(`area-${slug}`),
      name: newHubName.trim(),
      state: newState.trim(),
      enabled: true,
      activeVendors: 1,
      customerDemand: newHubDemand,
    };
    addDeliveryZone(newZone);
    setNewHubName("");
    setShowAddModal(false);
    setFeedback(`Hub "${newZone.name}" (${newZone.state}) updated locally (preview) — not saved.`);
  };

  return (
    <Page
      title="Regional coverage & marketplace directory"
      eyebrow="Platform expansion"
      description="Maintain standardized States and municipal hubs across Nigeria. Any kitchen in any state can sign up, manage their own fulfillment, or offer pickup."
    >
      {/* Top Expansion Summary Cards */}
      <div className={styles.grid}>
        <article className={`card ${styles.metric}`}>
          <span>Active Nigerian States</span>
          <strong>{availableStates.length} States</strong>
          <small>{availableStates.join(", ")}</small>
        </article>

        <article className={`card ${styles.metric}`}>
          <span>Standardized City Hubs</span>
          <strong>{zones.length} Neighborhoods</strong>
          <small>Address & discovery standardization</small>
        </article>

        <article className={`card ${styles.metric}`}>
          <span>Active Kitchens Nationwide</span>
          <strong style={{ color: "var(--color-green-700)" }}>{totalKitchens} Kitchens</strong>
          <small>Independent vendor-fulfilled</small>
        </article>
      </div>

      {/* Philosophy Callout Banner */}
      <aside
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "12px 16px",
          background: "#f0fdf4",
          border: "1px solid #bbf7d0",
          borderRadius: 12,
          fontSize: "0.75rem",
          color: "var(--color-green-700)",
        }}
      >
        <Globe size={18} style={{ flexShrink: 0 }} />
        <span>
          <strong>Open Marketplace Architecture:</strong> MealHrs empowers independent kitchens in any state to operate professionally. Kitchens define their own delivery radius, prices, and pickup windows in their kitchen settings.
        </span>
      </aside>

      <section className={`card ${styles.section}`}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <div>
            <h2>Regional Hubs Directory ({filteredZones.length})</h2>
            <p style={{ margin: 0, fontSize: "0.74rem", color: "var(--color-muted)" }}>
              Standardized locations used by customers to discover local kitchens.
            </p>
          </div>

          <Button size="sm" onClick={() => setShowAddModal(true)}>
            <Plus size={15} />
            Add city / neighborhood hub
          </Button>
        </div>

        {/* State Filter Tabs & Search */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
          <div style={{ display: "flex", gap: 6, overflowX: "auto" }}>
            <Button
              size="sm"
              variant={selectedState === "all" ? "primary" : "secondary"}
              onClick={() => setSelectedState("all")}
            >
              All States ({zones.length})
            </Button>
            {availableStates.map((st) => (
              <Button
                key={st}
                size="sm"
                variant={selectedState === st ? "primary" : "secondary"}
                onClick={() => setSelectedState(st)}
              >
                {st}
              </Button>
            ))}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "#fff", border: "1px solid var(--color-line)", borderRadius: 10, width: "min(280px, 100%)" }}>
            <Search size={15} color="var(--color-muted)" />
            <input
              type="search"
              aria-label="Filter hubs"
              placeholder="Filter by hub name or state..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ border: "none", outline: "none", width: "100%", fontSize: "0.76rem" }}
            />
          </div>
        </div>

        {/* Hubs List */}
        <div className={styles.zoneList}>
          {filteredZones.map((item) => (
            <div className={styles.zone} key={item.areaId}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ padding: 8, borderRadius: 8, background: "#f8f9fa" }}>
                  <MapPin size={16} color="var(--color-muted)" />
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong>{item.name}</strong>
                    {item.isAutoDiscovered ? (
                      <span style={{ fontSize: "0.62rem", padding: "1px 6px", background: "#f0fdf4", color: "var(--color-green-700)", border: "1px solid #bbf7d0", borderRadius: 4, fontWeight: 600 }}>
                        Auto-detected from kitchen
                      </span>
                    ) : (
                      <span style={{ fontSize: "0.62rem", padding: "1px 6px", background: "#f8f9fa", color: "var(--color-muted)", border: "1px solid var(--color-line)", borderRadius: 4, fontWeight: 500 }}>
                        Directory Hub
                      </span>
                    )}
                  </div>
                  <span>
                    State: <strong>{item.state ?? "Lagos"}</strong> · {item.activeVendors} active kitchen{item.activeVendors === 1 ? "" : "s"} · {item.customerDemand} customer demand
                  </span>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Status tone={item.enabled ? "success" : "neutral"}>
                  {item.enabled ? "Active Directory" : "Paused"}
                </Status>
                <button
                  type="button"
                  className={styles.switch}
                  aria-label={`${item.enabled ? "Pause" : "Enable"} ${item.name} directory hub`}
                  aria-pressed={item.enabled}
                  onClick={() => {
                    toggleDeliveryZone(item.areaId);
                    setFeedback(`${item.name} availability updated locally (preview) — not saved.`);
                  }}
                >
                  <i />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Add City / State Hub Modal */}
      {showAddModal ? (
        <AdminDialog open title="Add Regional Hub to Directory" onClose={() => setShowAddModal(false)}>
          <form onSubmit={handleAddHub} style={{ display: "grid", gap: 14 }}>
            <Field label="State / Federal Territory">
              <select
                value={newState}
                onChange={(e) => setNewState(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid var(--color-line)",
                  background: "#fff",
                }}
              >
                <option value="Lagos">Lagos</option>
                <option value="Abuja (FCT)">Abuja (FCT)</option>
                <option value="Rivers">Rivers (Port Harcourt)</option>
                <option value="Oyo">Oyo (Ibadan)</option>
                <option value="Enugu">Enugu</option>
                <option value="Kano">Kano</option>
                <option value="Delta">Delta</option>
                <option value="Ogun">Ogun</option>
                <option value="Edo">Edo (Benin City)</option>
              </select>
            </Field>

            <Field label="Neighborhood / City Hub Name">
              <input
                required
                placeholder="e.g. Wuse 2, Garki, Bodija, Lekki Phase 1, Old GRA"
                value={newHubName}
                onChange={(e) => setNewHubName(e.target.value)}
              />
            </Field>

            <Field label="Customer Demand Signal">
              <select
                value={newHubDemand}
                onChange={(e) => setNewHubDemand(e.target.value as typeof newHubDemand)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid var(--color-line)",
                  background: "#fff",
                }}
              >
                <option value="high">High Demand</option>
                <option value="steady">Steady Demand</option>
                <option value="low">Emerging Area</option>
              </select>
            </Field>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
              <Button type="button" variant="secondary" onClick={() => setShowAddModal(false)}>
                Cancel
              </Button>
              <Button type="submit">Add hub (preview)</Button>
            </div>
          </form>
        </AdminDialog>
      ) : null}

      {feedback ? <p className={styles.feedback} role="status">{feedback}</p> : null}
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* 9. FINANCE VIEW & PAYOUT LEDGER                                            */
/* -------------------------------------------------------------------------- */

export function AdminFinanceView({ finance }: Readonly<{ finance: AdminFinancePreview }>) {
  const payouts = finance.vendorPayouts ?? [];

  return (
    <Page
      title="Platform finance"
      eyebrow="Commercial ledger"
      description="Order value and fees computed by MealHrs. Payouts are switched off pending a settlement decision."
    >
      <div className={styles.grid}>
        <Metric label="Gross order value" value={formatMoneyOrNA(finance.grossOrderValue)} hint={finance.periodLabel} />
        <Metric label="Platform revenue" value={formatMoneyOrNA(finance.platformRevenue)} hint={finance.commissionRatePercent == null ? NOT_AVAILABLE : `${finance.commissionRatePercent}% platform rate`} />
        <Metric label="Refund exposure" value={formatMoneyOrNA(finance.refundExposure)} hint="Refunds requested, not yet processed" />
      </div>

      <section className={`card ${styles.section}`}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <div>
            <h2>Vendor balances (preview)</h2>
            <p style={{ margin: 0, fontSize: "0.74rem", color: "var(--color-muted)" }}>
              Payouts are not available yet: no settlement, refund, or payout transfer is connected from this page. Payouts are switched off pending a settlement decision.
            </p>
          </div>
          <Button size="sm" disabled title="Not available yet">
            <Landmark size={15} />
            Payout batch: not available yet
          </Button>
        </div>

        {payouts.length === 0 ? (
          <p style={{ margin: 0, fontSize: "0.74rem", color: "var(--color-muted)" }}>No vendor balances yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem", textAlign: "left" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--color-line)", color: "var(--color-muted)" }}>
                  <th style={{ padding: "8px 10px" }}>Kitchen</th>
                  <th style={{ padding: "8px 10px" }}>Orders</th>
                  <th style={{ padding: "8px 10px" }}>Gross sales</th>
                  <th style={{ padding: "8px 10px" }}>Fees</th>
                  <th style={{ padding: "8px 10px" }}>Net owed</th>
                  <th style={{ padding: "8px 10px" }}>Bank account</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p.vendorId} style={{ borderBottom: "1px solid var(--color-line)" }}>
                    <td style={{ padding: "10px", fontWeight: 600 }}>{p.vendorName}</td>
                    <td style={{ padding: "10px" }}>{p.orderCount}</td>
                    <td style={{ padding: "10px" }}>{formatMoneyOrNA(p.grossAmount)}</td>
                    <td style={{ padding: "10px", color: "var(--color-muted)" }}>{formatMoneyOrNA(p.feeAmount)}</td>
                    <td style={{ padding: "10px", fontWeight: 600 }}>{formatMoneyOrNA(p.netPayout)}</td>
                    <td style={{ padding: "10px" }}>
                      <span>{p.bankName}</span>
                      <small style={{ display: "block", color: "var(--color-muted)" }}>{maskAccountNumber(p.accountNumber)}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={`card ${styles.section}`}>
        <h2>Platform commission</h2>
        <p style={{ margin: 0, fontSize: "0.74rem", color: "var(--color-muted)" }}>
          Current rate: <strong>{finance.commissionRatePercent == null ? NOT_AVAILABLE : `${finance.commissionRatePercent}%`}</strong>. Changing the rate is not available yet.
        </p>
      </section>
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* 10. PLATFORM ANALYTICS VIEW                                                */
/* -------------------------------------------------------------------------- */

export function AdminAnalyticsView({ analytics }: Readonly<{ analytics: AdminAnalyticsPreview }>) {
  const topDishes = analytics.topDishes ?? [];
  return (
    <Page
      title="Platform analytics & insights"
      eyebrow="Performance metrics"
      description={`Figures computed from MealHrs orders for ${analytics.periodLabel}. Metrics MealHrs cannot compute yet show as not available.`}
    >
      <div className={styles.grid}>
        <Metric label="Active customers" value={formatCountOrNA(analytics.activeCustomers)} hint={analytics.periodLabel} />
        <Metric label="Active kitchens" value={formatCountOrNA(analytics.activeVendors)} hint="Approved storefronts" />
        <Metric label="Completed orders" value={formatCountOrNA(analytics.completedOrders)} hint={`${formatCountOrNA(analytics.completionRate, "%")} completion rate`} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
        <Metric label="Average Kitchen Prep Time" value={formatCountOrNA(analytics.avgPrepMinutes, " minutes")} hint="From order confirmation to ready" />
        <Metric label="Average delivery time" value={formatCountOrNA(analytics.avgTransitMinutes, " minutes")} hint="Vendor-arranged delivery" />
      </div>

      <section className={`card ${styles.section}`}>
        <h2>Top Selling Dishes</h2>
        {topDishes.length === 0 ? (
          <p>{NOT_AVAILABLE}</p>
        ) : (
          <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
            {topDishes.map((dish, i) => (
              <div key={`${dish.vendorName}-${dish.name}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", background: "#f8f9fa", borderRadius: 8, fontSize: "0.74rem" }}>
                <div>
                  <strong>#{i + 1} {dish.name}</strong>
                  <span style={{ display: "block", color: "var(--color-muted)", fontSize: "0.68rem" }}>{dish.vendorName} · {dish.ordersCount} orders</span>
                </div>
                <strong style={{ color: "var(--color-green-700)" }}>{formatMoneyOrNA(dish.grossSales)}</strong>
              </div>
            ))}
          </div>
        )}
      </section>
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* 11. ROLES & ACCESS VIEW                                                    */
/* -------------------------------------------------------------------------- */

export function AdminRolesView({ roles: initialRoles }: Readonly<{ roles: readonly AdminRoleRecord[] }>) {
  const { staffRoles, inviteStaffMember, toggleStaffStatus } = useAdminActivity();
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<AdminRoleType>("operations");
  const [feedback, setFeedback] = useState("");

  const roles = staffRoles.length > 0 ? staffRoles : initialRoles;

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteName || !inviteEmail) return;
    inviteStaffMember({
      name: inviteName.trim(),
      email: inviteEmail.trim(),
      role: inviteRole,
    });
    setInviteName("");
    setInviteEmail("");
    setShowInviteModal(false);
    setFeedback(`Invitation for ${inviteName.trim()} updated locally (preview) — not saved and no email was sent.`);
  };

  return (
    <Page
      title="Roles, staff & permissions"
      eyebrow="Platform governance"
      description="Manage administrative staff access and view the granular role-based permissions matrix."
    >
      <section className={`card ${styles.section}`}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <h2>Authorized Staff Accounts ({roles.length})</h2>
          <Button size="sm" onClick={() => setShowInviteModal(true)}>
            <UserPlus size={15} />
            Invite team member
          </Button>
        </div>

        <div className={styles.roleList}>
          {roles.map((role) => (
            <div className={styles.role} key={role.id}>
              <div>
                <strong>{role.name}</strong>
                <span>
                  {role.email} · {role.role.replaceAll("_", " ").toUpperCase()}
                </span>
              </div>
              <div>
                <span className={styles.pill}>{role.status}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    toggleStaffStatus(role.id);
                    setFeedback(`${role.name}'s status updated locally (preview) — not saved.`);
                  }}
                >
                  {role.status === "active" ? "Deactivate" : "Activate"}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Permissions Matrix */}
      <section className={`card ${styles.section}`}>
        <h2>Granular RBAC Permissions Matrix</h2>
        <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--color-muted)" }}>
          Planned staff tiers. Today the server checks a single admin role; these tiers are not enforced yet.
        </p>
        <div style={{ overflowX: "auto", marginTop: 12 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.74rem", textAlign: "left" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--color-line)", color: "var(--color-muted)" }}>
                <th style={{ padding: "8px 10px" }}>Capability</th>
                <th style={{ padding: "8px 10px" }}>Super Admin</th>
                <th style={{ padding: "8px 10px" }}>Operations</th>
                <th style={{ padding: "8px 10px" }}>Support</th>
                <th style={{ padding: "8px 10px" }}>Finance</th>
              </tr>
            </thead>
            <tbody>
              {[
                { cap: "Approve / Pause Kitchen Storefronts", sa: true, op: true, su: false, fi: false },
                { cap: "Reassign Riders & Extend Prep Buffers", sa: true, op: true, su: true, fi: false },
                { cap: "Dispute Refunds & Vouchers", sa: true, op: false, su: true, fi: false },
                { cap: "Payout batches (not available yet)", sa: false, op: false, su: false, fi: false },
                { cap: "Emergency Ordering Kill-Switch", sa: true, op: true, su: false, fi: false },
                { cap: "Invite & Manage Staff Accounts", sa: true, op: false, su: false, fi: false },
              ].map((row) => (
                <tr key={row.cap} style={{ borderBottom: "1px solid var(--color-line)" }}>
                  <td style={{ padding: "10px", fontWeight: 500 }}>{row.cap}</td>
                  <td style={{ padding: "10px" }}>{row.sa ? <Check size={15} color="var(--color-green-700)" /> : <X size={15} color="#9ca3af" />}</td>
                  <td style={{ padding: "10px" }}>{row.op ? <Check size={15} color="var(--color-green-700)" /> : <X size={15} color="#9ca3af" />}</td>
                  <td style={{ padding: "10px" }}>{row.su ? <Check size={15} color="var(--color-green-700)" /> : <X size={15} color="#9ca3af" />}</td>
                  <td style={{ padding: "10px" }}>{row.fi ? <Check size={15} color="var(--color-green-700)" /> : <X size={15} color="#9ca3af" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Invite Modal */}
      {showInviteModal ? (
        <AdminDialog open title="Invite Admin Team Member" onClose={() => setShowInviteModal(false)}>
          <form onSubmit={handleInvite} style={{ display: "grid", gap: 14 }}>
            <Field label="Full Name">
              <input
                required
                placeholder="e.g. Fola Davies"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
              />
            </Field>

            <Field label="Work Email Address">
              <input
                required
                type="email"
                placeholder="fola@mealhrs.example"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
            </Field>

            <Field label="Platform Role Tier">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as AdminRoleType)}
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid var(--color-line)",
                  background: "#fff",
                }}
              >
                <option value="operations">Operations Lead</option>
                <option value="support">Customer Support Specialist</option>
                <option value="finance">Finance Officer</option>
                <option value="super_admin">Super Administrator</option>
              </select>
            </Field>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
              <Button type="button" variant="secondary" onClick={() => setShowInviteModal(false)}>
                Cancel
              </Button>
              <Button type="submit">Add invite (preview)</Button>
            </div>
          </form>
        </AdminDialog>
      ) : null}

      {feedback ? <p className={styles.feedback} role="status">{feedback}</p> : null}
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* 12. AUDIT LOG VIEW                                                         */
/* -------------------------------------------------------------------------- */

export function AdminAuditView({ entries: initialEntries }: Readonly<{ entries: readonly AdminAuditEntry[] }>) {
  const { auditLog } = useAdminActivity();
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [search, setSearch] = useState("");

  const list = auditLog.length > 0 ? auditLog : initialEntries;

  const filtered = useMemo(() => {
    return list.filter((item) => {
      const matchesSearch =
        item.action.toLowerCase().includes(search.toLowerCase()) ||
        item.target.toLowerCase().includes(search.toLowerCase()) ||
        item.actor.toLowerCase().includes(search.toLowerCase());
      const matchesCategory = filterCategory === "all" || item.category === filterCategory;
      return matchesSearch && matchesCategory;
    });
  }, [list, search, filterCategory]);

  const exportAuditCsv = () => {
    const headers = ["Timestamp", "Actor", "Action", "Target", "Category"];
    const rows = filtered.map((e) => [
      `"${e.occurredAt}"`,
      `"${e.actor}"`,
      `"${e.action}"`,
      `"${e.target}"`,
      e.category ?? "general",
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `MealHrs_Audit_Trail_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <Page
      title="Audit trail"
      eyebrow="Security & trace"
      description="Entries from MealHrs plus actions taken in this tab. Entries marked preview happened only in this browser tab and were not saved."
    >
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "#fff", border: "1px solid var(--color-line)", borderRadius: 10, width: "min(320px, 100%)" }}>
          <Search size={15} color="var(--color-muted)" />
          <input
            type="search"
            aria-label="Search audit entries"
            placeholder="Search action, actor, or order ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ border: "none", outline: "none", width: "100%", fontSize: "0.78rem" }}
          />
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <select
            aria-label="Filter audit entries by category"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid var(--color-line)", fontSize: "0.75rem", background: "#fff" }}
          >
            <option value="all">All Categories</option>
            <option value="vendor">Vendor Compliance</option>
            <option value="order">Order Intervention</option>
            <option value="dispute">Disputes & Refunds</option>
            <option value="delivery">Delivery & Surge</option>
            <option value="finance">Finance</option>
            <option value="settings">Settings & checkout freeze</option>
            <option value="security">Security & Roles</option>
          </select>

          <Button size="sm" variant="secondary" onClick={exportAuditCsv}>
            <Download size={14} />
            Export Log
          </Button>
        </div>
      </div>

      <section className={`card ${styles.section}`}>
        <ol className={styles.auditList}>
          {filtered.length === 0 ? (
            <p style={{ margin: 12, color: "var(--color-muted)", fontSize: "0.78rem" }}>No audit entries match your filter.</p>
          ) : (
            filtered.map((entry) => (
              <li key={entry.id}>
                <span className={styles.auditDot} aria-hidden="true" />
                <div>
                  <strong>{entry.action}</strong>
                  {entry.preview ? <span className={styles.pill} style={{ marginLeft: 6 }}>Preview — not saved</span> : null}
                  <p>
                    {entry.actor} · <strong>Target: {entry.target}</strong>
                  </p>
                </div>
                <small>
                  {entry.occurredAt} · {entry.category ?? "security"}
                </small>
              </li>
            ))
          )}
        </ol>
      </section>
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* 13. SETTINGS & EMERGENCY KILL-SWITCH VIEW                                  */
/* -------------------------------------------------------------------------- */

export type SetFreezeAction = (input: Readonly<{ enabled: boolean; reason: string }>) => Promise<ActionResult<PlatformStatus>>;

export function AdminSettingsView({
  settings,
  onSetFreeze,
}: Readonly<{ settings: AdminPlatformSettings; onSetFreeze: SetFreezeAction }>) {
  const {
    maintenanceBannerEnabled,
    toggleMaintenanceBanner,
    emergencyKillSwitchEnabled,
    emergencyNotice,
    platformStatus,
    applyPlatformStatus,
    supportEmail,
    setSupportEmail,
    serviceFeeLabel,
    setServiceFeeLabel,
    minOrderValueNgn,
    setMinOrderValueNgn,
  } = useAdminActivity();

  const [saved, setSaved] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [freezeReason, setFreezeReason] = useState("");
  const [freezeError, setFreezeError] = useState("");
  const [freezeMessage, setFreezeMessage] = useState("");
  const [pending, setPending] = useState(false);
  const effectiveSupportEmail = supportEmail || (settings.supportEmail ?? "");
  const effectiveServiceLabel = serviceFeeLabel || settings.orderServiceFeeLabel;
  const nextEnabled = !emergencyKillSwitchEnabled;

  const submitFreeze = async (event: React.FormEvent) => {
    event.preventDefault();
    if (freezeReason.trim().length < 3) return setFreezeError("Add a reason of at least 3 characters.");
    setPending(true);
    const result = await onSetFreeze({ enabled: nextEnabled, reason: freezeReason.trim() });
    setPending(false);
    if (!result.ok) return setFreezeError(result.message);
    applyPlatformStatus(result.data);
    setFreezeMessage(result.data.checkoutFrozen ? "Checkout is now paused for all customers." : "Checkout is open again.");
    setFreezeReason("");
    setFreezeError("");
    setConfirmOpen(false);
  };

  return (
    <Page
      title="Platform settings & emergency controls"
      eyebrow="Platform parameters"
      description="The checkout freeze is saved by MealHrs. The other settings on this page are local previews and are not saved."
    >
      <section
        className="card"
        style={{
          padding: 20,
          border: `1.5px solid ${emergencyKillSwitchEnabled ? "#fca5a5" : "var(--color-line)"}`,
          background: emergencyKillSwitchEnabled ? "#fef2f2" : "#fff",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 14 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <Flame size={18} color={emergencyKillSwitchEnabled ? "#b91c1c" : "var(--color-muted)"} aria-hidden="true" />
              <h2 style={{ margin: 0, fontSize: "1.05rem", color: emergencyKillSwitchEnabled ? "#991b1b" : "var(--color-ink)" }}>
                Emergency checkout freeze
              </h2>
            </div>
            <p style={{ margin: 0, fontSize: "0.75rem", color: emergencyKillSwitchEnabled ? "#7f1d1d" : "var(--color-muted)", maxWidth: 580 }}>
              {platformStatus
                ? emergencyKillSwitchEnabled
                  ? `New checkouts are paused. Reason: ${emergencyNotice || "not given"}.`
                  : "Checkout is open. Freezing stops all new checkouts until you lift it; confirmed orders are not affected."
                : "We couldn't load the current checkout status. Refresh before changing it."}
            </p>
          </div>

          <Button
            size="sm"
            variant={emergencyKillSwitchEnabled ? "secondary" : "danger"}
            disabled={!platformStatus}
            onClick={() => setConfirmOpen(true)}
          >
            {emergencyKillSwitchEnabled ? "Lift checkout freeze…" : "Freeze checkout…"}
          </Button>
        </div>
        {freezeMessage ? (
          <p className={styles.feedback} role="status" style={{ marginTop: 12 }}>{freezeMessage}</p>
        ) : null}
      </section>

      <AdminDialog
        open={confirmOpen}
        title={nextEnabled ? "Freeze checkout for everyone?" : "Lift the checkout freeze?"}
        description={nextEnabled ? "Customers will not be able to place new orders until the freeze is lifted." : "Customers will be able to check out again."}
        onClose={() => setConfirmOpen(false)}
      >
        <form onSubmit={submitFreeze} style={{ display: "grid", gap: 12 }} noValidate>
          <Field label="Reason (recorded in the audit log)">
            <textarea rows={3} maxLength={500} value={freezeReason} onChange={(event) => setFreezeReason(event.target.value)} />
          </Field>
          {freezeError ? <Notice tone="danger">{freezeError}</Notice> : null}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button type="button" variant="secondary" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button type="submit" variant={nextEnabled ? "danger" : "primary"} disabled={pending}>
              {pending ? "Saving…" : nextEnabled ? "Freeze checkout" : "Lift freeze"}
            </Button>
          </div>
        </form>
      </AdminDialog>

      <section className={`card ${styles.section}`}>
        <h2>Marketplace parameters (preview)</h2>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            setSaved(true);
          }}
        >
          <Toggle
            label="Maintenance banner (preview)"
            detail="Shows a banner in this admin tab only. Customers and vendors do not see it yet."
            value={maintenanceBannerEnabled}
            onChange={(val) => toggleMaintenanceBanner(val)}
          />

          <Field label="Support email">
            <input type="email" value={effectiveSupportEmail} onChange={(event) => setSupportEmail(event.target.value)} />
          </Field>

          <Field label="Customer service-fee label">
            <input value={effectiveServiceLabel} onChange={(event) => setServiceFeeLabel(event.target.value)} />
          </Field>

          <Field label="Minimum checkout order value (NGN)">
            <input type="number" value={minOrderValueNgn} onChange={(event) => setMinOrderValueNgn(Number(event.target.value))} />
          </Field>

          <div className={styles.formFoot}>
            <Button type="submit" variant="secondary">
              Apply preview
            </Button>
            {saved ? (
              <p className={styles.saved} role="status">
                Updated locally (preview) — not saved.
              </p>
            ) : null}
          </div>
        </form>
      </section>
    </Page>
  );
}

/* -------------------------------------------------------------------------- */
/* REUSABLE HELPERS                                                           */
/* -------------------------------------------------------------------------- */

function Page({
  children,
  description,
  eyebrow,
  title,
}: Readonly<{ children: ReactNode; description: string; eyebrow: string; title: string }>) {
  return (
    <div>
      <header className={styles.head}>
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
      <div className="stack-lg">{children}</div>
    </div>
  );
}

function Metric({ hint, label, value }: Readonly<{ hint: string; label: string; value: string }>) {
  return (
    <article className={`card ${styles.metric}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{hint}</small>
    </article>
  );
}

function Field({ children, label }: Readonly<{ children: ReactNode; label: string }>) {
  const id = useId();
  const control = isValidElement<{ id?: string }>(children) ? cloneElement(children, { id }) : children;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {control}
    </div>
  );
}

function Toggle({
  detail,
  label,
  onChange,
  value,
}: Readonly<{ detail: string; label: string; onChange: (value: boolean) => void; value: boolean }>) {
  return (
    <div className={styles.setting}>
      <div>
        <h2>{label}</h2>
        <p>{detail}</p>
      </div>
      <button
        type="button"
        className={styles.switch}
        aria-label={label}
        aria-pressed={value}
        onClick={() => onChange(!value)}
      >
        <i />
      </button>
    </div>
  );
}
