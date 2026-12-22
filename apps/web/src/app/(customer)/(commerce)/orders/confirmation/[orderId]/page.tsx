import { asOrderId } from "@mealhrs/domain";
import { notFound } from "next/navigation";
import { ConfirmationView } from "@/features/orders/confirmation-view";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export default async function ConfirmationPage({ params }: { params: Promise<{ orderId: string }> }) {
  await requireRole("customer", "vendor", "admin");
  const { orderId } = await params;
  const result = await repositories.commerce.getOrder(asOrderId(orderId));
  if (!result.ok) {
    if (result.error.code === "not_found") notFound();
    throw new Error(result.error.message);
  }
  return <ConfirmationView order={result.data} />;
}
