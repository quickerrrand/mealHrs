import { asMealDropId } from "@mealhrs/domain";
import Image from "next/image";
import { notFound } from "next/navigation";
import { DropControls } from "@/features/meal-drops/drop-controls";
import styles from "@/features/discovery/discovery.module.css";
import { repositories } from "@/lib/repositories";
import { getActiveAreaId } from "@/lib/active-area";
import { areaName } from "@/features/location/area-copy";
import { PreviewDropDetail } from "@/features/meal-drops/preview-drop-detail";

export default async function DropPage({ params }: Readonly<{ params: Promise<{ dropId: string }> }>) {
  const { dropId } = await params;
  const liveApi = process.env.USE_HTTP_API === "true" || process.env.NEXT_PUBLIC_USE_HTTP_API === "true";
  const [result, activeAreaId] = await Promise.all([
    repositories.catalog.getMealDrop(asMealDropId(dropId)),
    getActiveAreaId(),
  ]);

  if (!result.ok) {
    if (liveApi) notFound();
    const dashboardResult = await repositories.vendor.getDashboard();
    if (!dashboardResult.ok) notFound();
    const eligibility = await repositories.delivery.checkEligibility({ vendorId: dashboardResult.data.vendor.id, areaId: activeAreaId });
    if (!eligibility.ok) throw new Error(eligibility.error.message);
    return <PreviewDropDetail dropId={dropId} vendor={dashboardResult.data.vendor} eligibility={eligibility.data} areaName={areaName(activeAreaId)} now={new Date().toISOString()} />;
  }

  const { mealDrop, vendor, dishes } = result.data;
  const [eligibility, ...offers] = await Promise.all([
    repositories.delivery.checkEligibility({ vendorId: vendor.id, areaId: activeAreaId }),
    ...mealDrop.items.map((item) => repositories.catalog.getOffer(item.offerId)),
  ]);
  if (!eligibility.ok) throw new Error(eligibility.error.message);

  const selections = mealDrop.items.flatMap((item, index) => {
    const offer = offers[index];
    const dish = dishes.find((candidate) => candidate.id === item.dishId);
    return offer?.ok && dish ? [{ offer: offer.data, dish, quantityLimit: item.quantityLimit }] : [];
  });

  return (
    <div className="page">
      <section className={styles.detailLayout}>
        <div className={styles.detailMedia}>
          <Image src={mealDrop.imageUrl} alt={mealDrop.name} width={960} height={1100} priority />
        </div>
        <DropControls mealDrop={mealDrop} vendor={vendor} eligibility={eligibility.data} selections={selections} areaName={areaName(activeAreaId)} now={new Date().toISOString()} liveApi={liveApi} />
      </section>
    </div>
  );
}
