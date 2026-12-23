"use client";

import type { PlatformStatus } from "@mealhrs/contracts";
import { deriveCoverageHubs } from "@mealhrs/domain";
import type {
  AdminAuditEntry,
  AdminCustomerRecord,
  AdminDashboardSnapshot,
  AdminDeliveryZone,
  AdminDispute,
  AdminDisputeResolution,
  AdminModerationItem,
  AdminOrderReview,
  AdminRoleRecord,
  AdminVendorReview,
} from "@mealhrs/domain";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

export type AdminRoleType = AdminRoleRecord["role"];

/**
 * Admin workspace state, seeded from the server snapshot the (admin) layout loads (H-17).
 * Only the checkout freeze is real (it comes from GET /v1/platform/status and changes through the
 * killswitch server action). Every other mutation here is a local preview: it changes this tab
 * only, is never saved, and adds a `preview: true` audit entry.
 */
export type AdminActivityContextValue = Readonly<{
  adminName: string;

  vendors: readonly AdminVendorReview[];
  approveVendor: (vendorId: string, note?: string) => void;
  pauseVendor: (vendorId: string, reason?: string) => void;
  rejectVendor: (vendorId: string, reason: string) => void;

  customers: readonly AdminCustomerRecord[];
  toggleCustomerRestriction: (customerId: string, reason?: string) => void;

  orders: readonly AdminOrderReview[];
  recordKitchenIntervention: (orderId: string, actionNote: string) => void;
  addOrderPrepBuffer: (orderId: string, extraMinutes: number) => void;
  /** Records a refund the API accepted (POST /v1/admin/orders/:id/refund). */
  recordRefundRequested: (orderId: string, note: string) => void;
  markOrderReviewed: (orderId: string, note?: string) => void;

  disputes: readonly AdminDispute[];
  resolveDispute: (disputeId: string, resolution: AdminDisputeResolution) => void;

  moderationItems: readonly AdminModerationItem[];
  allowModerationItem: (id: string) => void;
  flagModerationItem: (id: string, reasonTag: string) => void;

  deliveryZones: readonly AdminDeliveryZone[];
  toggleDeliveryZone: (areaId: string) => void;
  addDeliveryZone: (zone: AdminDeliveryZone) => void;

  staffRoles: readonly AdminRoleRecord[];
  inviteStaffMember: (member: { name: string; email: string; role: AdminRoleType }) => void;
  toggleStaffStatus: (id: string) => void;

  auditLog: readonly AdminAuditEntry[];
  logAuditAction: (action: string, target: string, category?: AdminAuditEntry["category"]) => void;

  maintenanceBannerEnabled: boolean;
  toggleMaintenanceBanner: (enabled?: boolean) => void;
  /** Server truth from GET /v1/platform/status; false when unknown. */
  emergencyKillSwitchEnabled: boolean;
  emergencyNotice: string;
  platformStatus: PlatformStatus | null;
  applyPlatformStatus: (status: PlatformStatus) => void;
  supportEmail: string;
  setSupportEmail: (email: string) => void;
  serviceFeeLabel: string;
  setServiceFeeLabel: (label: string) => void;
  minOrderValueNgn: number;
  setMinOrderValueNgn: (val: number) => void;
}>;

const AdminActivityContext = createContext<AdminActivityContextValue | null>(null);

export function AdminActivityProvider({
  adminName = "Admin",
  children,
  platformStatus: initialPlatformStatus = null,
  snapshot = null,
}: Readonly<{
  adminName?: string;
  children: ReactNode;
  platformStatus?: PlatformStatus | null;
  snapshot?: AdminDashboardSnapshot | null;
}>) {
  const [vendors, setVendors] = useState<readonly AdminVendorReview[]>(snapshot?.vendors ?? []);
  const [customers, setCustomers] = useState<readonly AdminCustomerRecord[]>(snapshot?.customers ?? []);
  const [orders, setOrders] = useState<readonly AdminOrderReview[]>(snapshot?.orders ?? []);
  const [disputes, setDisputes] = useState<readonly AdminDispute[]>(snapshot?.disputes ?? []);
  const [moderationItems, setModerationItems] = useState<readonly AdminModerationItem[]>(snapshot?.moderation ?? []);
  const [baseDeliveryZones, setBaseDeliveryZones] = useState<readonly AdminDeliveryZone[]>(snapshot?.deliveryZones ?? []);
  const deliveryZones = useMemo(() => deriveCoverageHubs(baseDeliveryZones, vendors), [baseDeliveryZones, vendors]);
  const [staffRoles, setStaffRoles] = useState<readonly AdminRoleRecord[]>(snapshot?.roles ?? []);
  const [auditLog, setAuditLog] = useState<readonly AdminAuditEntry[]>(snapshot?.auditLog ?? []);

  const [platformStatus, setPlatformStatus] = useState<PlatformStatus | null>(initialPlatformStatus);
  const [maintenanceBannerEnabled, setMaintenanceBannerEnabled] = useState(snapshot?.settings.maintenanceBannerEnabled ?? false);
  const [supportEmail, setSupportEmail] = useState(snapshot?.settings.supportEmail ?? "");
  const [serviceFeeLabel, setServiceFeeLabel] = useState(snapshot?.settings.orderServiceFeeLabel ?? "");
  const [minOrderValueNgn, setMinOrderValueNgn] = useState(snapshot?.settings.minOrderValue?.amount ?? 0);

  const logAuditAction = useCallback(
    (action: string, target: string, category: AdminAuditEntry["category"] = "security") => {
      const now = new Date();
      const entry: AdminAuditEntry = {
        id: `audit-preview-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
        actor: adminName,
        action,
        target,
        occurredAt: `Today, ${now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`,
        preview: true,
        category,
      };
      setAuditLog((current) => [entry, ...current]);
    },
    [adminName],
  );

  const updateVendor = useCallback(
    (vendorId: string, patch: Partial<AdminVendorReview>, action: string, detail?: string) => {
      setVendors((current) => current.map((item) => (item.vendor.id === vendorId ? { ...item, ...patch } : item)));
      const name = vendors.find((item) => item.vendor.id === vendorId)?.vendor.name ?? vendorId;
      logAuditAction(action, detail ? `${name} (${detail})` : name, "vendor");
    },
    [vendors, logAuditAction],
  );

  const updateOrder = useCallback(
    (orderId: string, update: (item: AdminOrderReview) => AdminOrderReview, action: string, detail?: string) => {
      setOrders((current) => current.map((item) => (item.order.id === orderId ? update(item) : item)));
      logAuditAction(action, detail ? `Order #${orderId} (${detail})` : `Order #${orderId}`, "order");
    },
    [logAuditAction],
  );

  const value = useMemo<AdminActivityContextValue>(() => {
    const withNote = (item: AdminOrderReview, note: string, extra: Partial<NonNullable<AdminOrderReview["interventionDetails"]>> = {}) => ({
      ...item,
      interventionDetails: { ...item.interventionDetails, ...extra, adminActionNote: note },
    });
    return {
      adminName,
      vendors,
      approveVendor: (vendorId, note) =>
        updateVendor(vendorId, { status: "approved", reviewNote: note ?? "Approved by administrator" }, "Approved kitchen storefront"),
      pauseVendor: (vendorId, reason) => updateVendor(vendorId, { status: "paused", rejectionReason: reason }, "Paused kitchen storefront"),
      rejectVendor: (vendorId, reason) =>
        updateVendor(
          vendorId,
          { status: "paused", rejectionReason: reason, reviewNote: `Changes requested: ${reason}` },
          "Requested compliance changes",
          reason,
        ),
      customers,
      toggleCustomerRestriction: (customerId, reason) => {
        const customer = customers.find((item) => item.id === customerId);
        const restrict = customer?.status === "active";
        setCustomers((current) =>
          current.map((item) =>
            item.id === customerId
              ? { ...item, status: restrict ? "restricted" : "active", restrictionReason: restrict ? (reason ?? "Flagged by review") : undefined }
              : item,
          ),
        );
        logAuditAction(`Customer account ${restrict ? "restricted" : "restored"}`, customer?.name ?? customerId, "security");
      },
      orders,
      recordKitchenIntervention: (orderId, note) =>
        updateOrder(orderId, (item) => ({ ...withNote(item, note), interventionStatus: "none" }), "Kitchen support mediation", note),
      addOrderPrepBuffer: (orderId, extra) =>
        updateOrder(
          orderId,
          (item) => withNote(item, `Extended kitchen prep buffer by +${extra}m`, { prepBufferMinutes: (item.interventionDetails?.prepBufferMinutes ?? 0) + extra }),
          "Added kitchen prep buffer",
          `+${extra}m`,
        ),
      recordRefundRequested: (orderId, note) => updateOrder(orderId, (item) => withNote(item, note), "Refund requested through the API", note),
      markOrderReviewed: (orderId, note) =>
        updateOrder(orderId, (item) => ({ ...item, interventionStatus: "none", adminNote: note ?? "Reviewed by operations team" }), "Marked order reviewed"),
      disputes,
      resolveDispute: (disputeId, resolution) => {
        setDisputes((current) => current.map((item) => (item.id === disputeId ? { ...item, status: "resolved", resolution } : item)));
        const dispute = disputes.find((item) => item.id === disputeId);
        logAuditAction(
          `Resolved dispute (${resolution.resolutionType.replace("_", " ")})`,
          `${dispute?.topic ?? disputeId} - Order #${dispute?.orderId ?? ""}`,
          "dispute",
        );
      },
      moderationItems,
      allowModerationItem: (id) => {
        setModerationItems((current) => current.map((item) => (item.id === id ? { ...item, status: "visible" } : item)));
        logAuditAction("Approved marketplace content", moderationItems.find((item) => item.id === id)?.title ?? id, "security");
      },
      flagModerationItem: (id, reasonTag) => {
        setModerationItems((current) => current.map((item) => (item.id === id ? { ...item, status: "flagged", flagReasonTag: reasonTag } : item)));
        logAuditAction(`Flagged content (${reasonTag})`, moderationItems.find((item) => item.id === id)?.title ?? id, "security");
      },
      deliveryZones,
      toggleDeliveryZone: (areaId) => {
        const zone = deliveryZones.find((item) => item.areaId === areaId);
        setBaseDeliveryZones((current) =>
          current.some((item) => item.areaId === areaId)
            ? current.map((item) => (item.areaId === areaId ? { ...item, enabled: !item.enabled } : item))
            : zone
              ? [...current, { ...zone, enabled: !zone.enabled }]
              : current,
        );
        logAuditAction(zone?.enabled ? "Disabled delivery zone" : "Enabled delivery zone", zone?.name ?? areaId, "delivery");
      },
      addDeliveryZone: (zone) => {
        setBaseDeliveryZones((current) => [...current, zone]);
        logAuditAction("Created new delivery zone", zone.name, "delivery");
      },
      staffRoles,
      inviteStaffMember: (member) => {
        setStaffRoles((current) => [...current, { id: `admin-preview-${Date.now()}`, ...member, status: "invited" }]);
        logAuditAction("Invited new staff member", `${member.name} (${member.role})`, "security");
      },
      toggleStaffStatus: (id) => {
        setStaffRoles((current) =>
          current.map((member) => (member.id === id ? { ...member, status: member.status === "active" ? "invited" : "active" } : member)),
        );
        logAuditAction("Toggled staff access status", staffRoles.find((member) => member.id === id)?.name ?? id, "security");
      },
      auditLog,
      logAuditAction,
      maintenanceBannerEnabled,
      toggleMaintenanceBanner: (enabled) => {
        const next = enabled ?? !maintenanceBannerEnabled;
        setMaintenanceBannerEnabled(next);
        logAuditAction(next ? "Enabled maintenance banner (preview)" : "Disabled maintenance banner (preview)", "Platform App Shell", "settings");
      },
      emergencyKillSwitchEnabled: platformStatus?.checkoutFrozen ?? false,
      emergencyNotice: platformStatus?.reason ?? "",
      platformStatus,
      applyPlatformStatus: setPlatformStatus,
      supportEmail,
      setSupportEmail,
      serviceFeeLabel,
      setServiceFeeLabel,
      minOrderValueNgn,
      setMinOrderValueNgn,
    };
  }, [
    adminName,
    vendors,
    customers,
    orders,
    disputes,
    moderationItems,
    deliveryZones,
    staffRoles,
    auditLog,
    logAuditAction,
    updateVendor,
    updateOrder,
    maintenanceBannerEnabled,
    platformStatus,
    supportEmail,
    serviceFeeLabel,
    minOrderValueNgn,
  ]);

  return <AdminActivityContext.Provider value={value}>{children}</AdminActivityContext.Provider>;
}

const noop = () => {};

const defaultAdminActivityValue: AdminActivityContextValue = {
  adminName: "Admin",
  vendors: [],
  approveVendor: noop,
  pauseVendor: noop,
  rejectVendor: noop,
  customers: [],
  toggleCustomerRestriction: noop,
  orders: [],
  recordKitchenIntervention: noop,
  addOrderPrepBuffer: noop,
  recordRefundRequested: noop,
  markOrderReviewed: noop,
  disputes: [],
  resolveDispute: noop,
  moderationItems: [],
  allowModerationItem: noop,
  flagModerationItem: noop,
  deliveryZones: [],
  toggleDeliveryZone: noop,
  addDeliveryZone: noop,
  staffRoles: [],
  inviteStaffMember: noop,
  toggleStaffStatus: noop,
  auditLog: [],
  logAuditAction: noop,
  maintenanceBannerEnabled: false,
  toggleMaintenanceBanner: noop,
  emergencyKillSwitchEnabled: false,
  emergencyNotice: "",
  platformStatus: null,
  applyPlatformStatus: noop,
  supportEmail: "",
  setSupportEmail: noop,
  serviceFeeLabel: "",
  setServiceFeeLabel: noop,
  minOrderValueNgn: 0,
  setMinOrderValueNgn: noop,
};

export function useAdminActivity(): AdminActivityContextValue {
  return useContext(AdminActivityContext) ?? defaultAdminActivityValue;
}
