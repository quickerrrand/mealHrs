"use client";

import type { Notification } from "@mealhrs/contracts";
import { Bell } from "lucide-react";
import { useState } from "react";
import { ActionNotice, type ActionFailure, type ActionResult } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Status } from "@/components/ui/status";

const KIND_LABEL: Record<Notification["kind"], string> = {
  order_paid: "New order",
  order_update: "Order update",
  refund_processed: "Refund",
};

/**
 * In-app notifications from GET /v1/notifications (shared by the vendor and customer pages).
 * `onMarkRead` is the caller's server action; the item only shows as read after the API confirms it.
 */
export function NotificationList({
  items,
  onMarkRead,
}: Readonly<{ items: readonly Notification[]; onMarkRead: (id: string) => Promise<ActionResult<null>> }>) {
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [failure, setFailure] = useState<ActionFailure | null>(null);

  const markRead = async (id: string) => {
    setPendingId(id);
    const result = await onMarkRead(id);
    setPendingId(null);
    setFailure(result.ok ? null : result);
    if (result.ok) setReadIds((current) => new Set(current).add(id));
  };

  if (items.length === 0) {
    return <EmptyState icon={<Bell aria-hidden="true" size={22} />} title="No notifications yet" description="New orders, order updates and refunds will appear here." />;
  }

  return (
    <section className="card card--pad stack" aria-label="Notifications">
      <ActionNotice failure={failure} />
      <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0, gap: 12 }}>
        {items.map((item) => {
          const unread = item.readAt === null && !readIds.has(item.id);
          return (
            <li key={item.id} className="cluster" style={{ justifyContent: "space-between", borderBottom: "1px solid var(--color-line)", paddingBottom: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="cluster" style={{ gap: 6 }}>
                  <Status tone={unread ? "success" : "neutral"}>{KIND_LABEL[item.kind]}</Status>
                  <small className="vendor-muted">{new Date(item.createdAt).toLocaleString("en-NG")}</small>
                  {unread ? <span className="sr-only">Unread</span> : null}
                </div>
                <strong style={{ display: "block", fontSize: "0.78rem", margin: "4px 0 2px", fontWeight: unread ? 600 : 500 }}>{item.title}</strong>
                <p style={{ margin: 0, fontSize: "0.7rem" }}>{item.body}</p>
              </div>
              {unread ? (
                <Button size="sm" variant="ghost" disabled={pendingId === item.id} onClick={() => markRead(item.id)} aria-label={`Mark "${item.title}" as read`}>
                  Mark read
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
