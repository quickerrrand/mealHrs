import type { MealListing } from "@mealhrs/contracts";
import { formatMoney } from "@mealhrs/domain";
import { Status } from "@/components/ui/status";
import { ResultRow } from "@/features/discovery/result-row";
import styles from "@/features/discovery/discovery.module.css";

export function PreviewSearchMeals({ query, seed }: Readonly<{ now?: string; query: string; seed: readonly MealListing[] }>) {
  const normalized = query.trim().toLocaleLowerCase();
  const matching = (value: string) => !normalized || value.toLocaleLowerCase().includes(normalized);
  const meals = seed.filter((entry) => entry.offer.orderingMode === "immediate" && (matching(entry.dish.name) || matching(entry.dish.category)));

  if (!meals.length) return <div className={styles.empty}><p>No meals matched this search.</p></div>;
  return <div className={styles.resultList}>{meals.map(({ dish, offer, vendor }) => {
    const unavailable = offer.availability.status === "unavailable";
    return <ResultRow key={offer.id} href={`/dishes/${dish.id}`} imageUrl={dish.imageUrl} imageAlt={dish.name} title={dish.name} description={`${vendor.name} · ${vendor.publicArea}`} meta={<span className={styles.split}><Status tone={unavailable ? "neutral" : "success"}>{unavailable ? "Unavailable" : "Available now"}</Status><strong>{formatMoney(offer.price)}</strong></span>} />;
  })}</div>;
}
