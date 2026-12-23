import { NotificationList } from "@/components/notifications";
import { markNotificationReadAction } from "@/features/vendor/catalog-actions";
import { repositories } from "@/lib/repositories";

export default async function VendorNotificationsPage() {
  const result = await repositories.vendor.getNotifications();
  if (!result.ok) throw new Error(result.error.message);
  return (
    <div className="vendor-page">
      <header className="vendor-page-head">
        <div>
          <p className="vendor-eyebrow">Kitchen alerts</p>
          <h1>Vendor notifications</h1>
          <p>New paid orders, order updates and refunds for your kitchen.</p>
        </div>
      </header>
      <NotificationList items={result.data} onMarkRead={markNotificationReadAction} />
    </div>
  );
}
