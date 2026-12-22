import { VendorMenuView } from "@/features/vendor/operations/vendor-menu-view";
import { repositories } from "@/lib/repositories";
import { notFound } from "next/navigation";

export default async function VendorMenuPage({ searchParams }: Readonly<{ searchParams: Promise<{ create?: string }> }>) {
  const result = await repositories.vendor.getDashboard();
  if (!result.ok) notFound();
  const { create } = await searchParams;
  return <VendorMenuView menu={result.data.menu} operatingSchedule={result.data.operatingSchedule} initialAddOpen={create === "dish"} />;
}
