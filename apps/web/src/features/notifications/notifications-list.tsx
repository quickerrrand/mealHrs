"use client";

import type { Notification } from "@mealhrs/contracts";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { markNotificationReadAction } from "./actions";

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });

/** In-app notifications from GET /v1/notifications. A notification is marked read only after the API confirms. */
export function NotificationsList({ initialItems, previewMode = false }: Readonly<{ initialItems: readonly Notification[]; previewMode?: boolean }>) {
  const [items, setItems] = useState(initialItems);
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);

  const markRead = async (id: string) => {
    setPendingId(id);
    setError("");
    try {
      const result = await markNotificationReadAction(id);
      if (!result.ok) return setError(result.message);
      const readAt = new Date().toISOString();
      setItems((current) => current.map((item) => (item.id === id ? { ...item, readAt } : item)));
    } catch {
      setError("We couldn't reach MealHrs. Check your connection and try again.");
    } finally {
      setPendingId(null);
    }
  };

  if (items.length === 0) {
    return <EmptyState icon={<Bell />} title="No notifications yet" description="Payment, kitchen and refund updates for your orders will appear here." action={<Button asChild variant="secondary"><Link href="/orders">View your orders</Link></Button>} />;
  }

  return (
    <div className="stack">
      {previewMode ? <Notice>Frontend preview: these are sample notifications, not real order updates.</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <ul className="stack" aria-label="Notifications" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {items.map((item) => (
          <li className="card" key={item.id} style={{ padding: 16 }}>
            <div className="split">
              <strong>{item.title}</strong>
              {item.readAt ? <Status tone="neutral">Read</Status> : <Status>New</Status>}
            </div>
            <p style={{ margin: "6px 0" }}>{item.body}</p>
            <div className="split">
              <small><time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time></small>
              <div className="cluster">
                {item.orderId ? <Button asChild size="sm" variant="ghost"><Link href={`/orders/${item.orderId}`}>View order</Link></Button> : null}
                {item.readAt ? null : (
                  <Button size="sm" variant="secondary" disabled={pendingId === item.id} onClick={() => void markRead(item.id)} aria-label={`Mark "${item.title}" as read`}>
                    Mark as read
                  </Button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
