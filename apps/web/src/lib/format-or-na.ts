import { formatMoney, type Money, type Vendor } from "@mealhrs/domain";

export const NOT_AVAILABLE = "Not available yet";

/** The API returns null for figures it cannot know yet (H-5, M-5); never render them as 0 or "". */
export function formatMoneyOrNA(value: Money | null | undefined): string {
  return value ? formatMoney(value) : NOT_AVAILABLE;
}

export function formatCountOrNA(value: number | null | undefined, suffix = ""): string {
  return typeof value === "number" && Number.isFinite(value) ? `${value}${suffix}` : NOT_AVAILABLE;
}

export function textOrNA(value: string | null | undefined): string {
  return value?.trim() ? value : NOT_AVAILABLE;
}

/** Unrated kitchens have rating null: show "New", never a fake 0. */
export function formatRating(rating: Vendor["rating"]): string {
  return rating === null ? "New" : rating.toFixed(1);
}

export const NO_RATINGS = "No ratings yet";

/** Review header: "No ratings yet" until a visible review exists; never a fake 0. */
export function formatReviewSummary(average: number | null, count: number): string {
  return average === null || count === 0 ? NO_RATINGS : `${formatRating(average)} ★ · ${count} ${count === 1 ? "review" : "reviews"}`;
}
