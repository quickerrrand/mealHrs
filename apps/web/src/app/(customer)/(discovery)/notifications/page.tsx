import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import styles from "@/features/discovery/discovery.module.css";
import { NotificationsList } from "@/features/notifications/notifications-list";
import { repositories, usesHttpApi } from "@/lib/repositories";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await getSessionUser();
  const result = user ? await repositories.customer.getNotifications() : null;
  if (result && !result.ok) throw new Error(result.error.message);
  return (
    <div className="page page--narrow">
      <div className="page-head"><div><p className={styles.eyebrow}>Updates</p><h1>Notifications</h1></div></div>
      {result ? (
        <NotificationsList initialItems={result.data} previewMode={!usesHttpApi} />
      ) : (
        <EmptyState title="Sign in to see your notifications" description="Order, payment and refund updates are kept with your account." action={<Button asChild><Link href="/auth?next=/notifications">Sign in</Link></Button>} />
      )}
    </div>
  );
}
