import { DeliveryView } from "@/features/vendor/insights/vendor-insights";
import { repositories } from "@/lib/repositories";
import { notFound } from "next/navigation";

export default async function DeliveryPage() {
  const [result, areasResult] = await Promise.all([
    repositories.vendor.getDashboard(),
    repositories.delivery.getAreas(),
  ]);
  if (!result.ok) notFound();
  return (
    <DeliveryView
      zones={result.data.deliveryZones}
      pickupSettings={result.data.pickupSettings}
      availableAreas={areasResult.ok ? areasResult.data : []}
      liveApi={process.env.USE_HTTP_API === "true" || process.env.NEXT_PUBLIC_USE_HTTP_API === "true"}
    />
  );
}
