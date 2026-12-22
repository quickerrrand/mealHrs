import { Bell } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/** No notifications API exists yet, so nothing is invented here (M-7). */
export function NotificationsList() {
  return <EmptyState icon={<Bell />} title="Notifications are not available yet" description="Order updates will appear here once notifications launch. Your order page always shows the latest confirmed status." action={<Button asChild variant="secondary"><Link href="/orders">View your orders</Link></Button>} />;
}
