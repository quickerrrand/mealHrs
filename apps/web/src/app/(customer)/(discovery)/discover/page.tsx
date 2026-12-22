import type { Metadata } from "next";
import { ReelsFeed, type ReelItem } from "@/features/discovery/reels-feed";
import { loadDiscoveryFeed } from "@/features/discovery/load";
import { asAreaId, type FeedMode } from "@mealhrs/domain";
import type { FeedItem } from "@mealhrs/contracts";
import { repositories } from "@/lib/repositories";

export const metadata: Metadata = { title: "Discover food" };

export default async function DiscoverPage({ searchParams }: Readonly<{ searchParams: Promise<{ post?: string | string[] }> }>) {
  const requestedPost = (await searchParams).post;
  const postId = typeof requestedPost === "string" && requestedPost.length <= 128 ? requestedPost : undefined;
  const savedResult = postId ? await repositories.discovery.getSavedPosts() : null;
  const savedPost = savedResult?.ok ? savedResult.data.find(({ post }) => post.id === postId) : undefined;
  const areas = [asAreaId("area-ikotun"), asAreaId("area-egbe"), asAreaId("area-ikeja")] as const;
  const modes = ["near_me", "following", "explore_nigeria"] as const satisfies readonly FeedMode[];
  const feeds: Record<string, Record<FeedMode, ReelItem[]>> = {};
  const loaded = await Promise.all(areas.flatMap((area) => modes.map(async (mode) => ({
    area,
    mode,
    records: await loadDiscoveryFeed(mode, area),
  }))));

  for (const area of areas) feeds[area] = { near_me: [], following: [], explore_nigeria: [] };
  for (const { area, mode, records } of loaded) {
    const orderedRecords: readonly FeedItem[] = mode === "explore_nigeria" && savedPost
      ? [savedPost, ...records.filter(({ post }) => post.id !== savedPost.post.id)]
      : records;
    feeds[area]![mode] = orderedRecords.map(({ post, vendor, dish, offer }) => ({
      id: post.id,
      vendor: { id: vendor.id, name: vendor.name, handle: vendor.handle, slug: vendor.slug, publicArea: vendor.publicArea, verified: vendor.verified },
      caption: post.caption,
      media: post.media,
      engagement: post.engagement,
      ...(dish && offer ? { meal: {
        dishId: dish.id,
        offerId: offer.id,
        name: dish.name,
        imageUrl: dish.imageUrl,
        price: offer.price,
        optionGroups: dish.optionGroups,
        offerStatus: offer.availability.status === "unavailable" ? "unavailable" as const : offer.orderingMode === "meal_drop" ? "preorder" as const : "available" as const,
        ...(offer.mealDropId ? { mealDropId: offer.mealDropId } : {}),
      } } : {}),
    }));
  }

  return <ReelsFeed feeds={feeds} initialMode={savedPost ? "explore_nigeria" : "near_me"} liveApi={process.env.USE_HTTP_API === "true" || process.env.NEXT_PUBLIC_USE_HTTP_API === "true"} />;
}
