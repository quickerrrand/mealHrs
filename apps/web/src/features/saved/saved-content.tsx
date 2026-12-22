"use client";

import type { FeedItem, MealListing } from "@mealhrs/contracts";
import type { Vendor } from "@mealhrs/domain";
import { Sparkles, Store, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Status } from "@/components/ui/status";
import { MealCard } from "@/features/discovery/meal-card";
import { ResultRow } from "@/features/discovery/result-row";
import { SegmentedTabs, type TabItem } from "../discovery/segmented-tabs";
import styles from "../discovery/discovery.module.css";
import { useCustomerActivity } from "@/lib/customer-activity-context";
import { formatRating } from "@/lib/format-or-na";
import { SocialErrorNotice } from "./social-error-notice";

export function SavedContent({
  allMeals = [],
  allVendors = [],
  savedPosts = [],
  tabs: fallbackTabs,
}: Readonly<{
  allMeals?: readonly MealListing[];
  allVendors?: readonly Vendor[];
  /** GET /v1/discovery/saved-posts (fixtures in mock mode). */
  savedPosts?: readonly FeedItem[];
  tabs?: readonly TabItem[];
}>) {
  const { isMealSaved, isVendorSaved, toggleSaveVendor, isPostSaved, toggleSavePost, socialReady } =
    useCustomerActivity();
  const visiblePosts = savedPosts.filter(({ post }) => !socialReady || isPostSaved(post.id));

  const savedMeals = useMemo(
    () => allMeals.filter((m) => isMealSaved(m.dish.id) || isMealSaved(m.offer.id)),
    [allMeals, isMealSaved],
  );

  const savedVendors = useMemo(
    () => allVendors.filter((v) => isVendorSaved(v.id)),
    [allVendors, isVendorSaved],
  );

  if (fallbackTabs && allMeals.length === 0 && allVendors.length === 0) {
    return <SegmentedTabs items={fallbackTabs} />;
  }

  const dynamicTabs: readonly TabItem[] = [
    {
      id: "meals",
      label: `Meals (${savedMeals.length})`,
      panel:
        savedMeals.length > 0 ? (
          <div className={styles.dishGrid}>
            {savedMeals.map((m) => (
              <div key={m.offer.id} style={{ position: "relative" }}>
                <MealCard {...m} />
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<UtensilsCrossed />}
            title="No saved meals yet"
            description="Tap the bookmark icon on any dish or pre-order drop to save it to your collection."
            action={
              <Button asChild>
                <Link href="/discover">Discover meals</Link>
              </Button>
            }
          />
        ),
    },
    {
      id: "posts",
      label: `Food stories (${visiblePosts.length})`,
      panel: visiblePosts.length > 0 ? (
        <div className={styles.resultList}>
          <SocialErrorNotice />
          {visiblePosts.map(({ post, vendor }) => (
            <div key={post.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: 12 }}>
              <ResultRow
                href={`/k/${vendor.slug}`}
                imageUrl={post.media.kind === "carousel" ? (post.media.items[0]?.src ?? vendor.coverUrl) : post.media.kind === "video" ? (post.media.poster ?? vendor.coverUrl) : post.media.src}
                imageAlt={post.media.kind === "carousel" ? (post.media.items[0]?.alt ?? vendor.name) : post.media.alt}
                title={vendor.name}
                description={post.caption}
              />
              <Button size="sm" variant="ghost" onClick={() => toggleSavePost(post.id)} aria-label={`Remove ${vendor.name} story from saved`}>
                Saved ✓
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Sparkles />}
          title="Your saved food stories live here"
          description="Save reels and cooking stories from local kitchens to revisit anytime."
          action={
            <Button asChild>
              <Link href="/discover">Watch reels</Link>
            </Button>
          }
        />
      ),
    },
    {
      id: "kitchens",
      label: `Kitchens (${savedVendors.length})`,
      panel:
        savedVendors.length > 0 ? (
          <div className={styles.resultList}>
            {savedVendors.map((vendor) => (
              <div
                key={vendor.id}
                style={{ display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: 12 }}
              >
                <ResultRow
                  href={`/k/${vendor.slug}`}
                  imageUrl={vendor.avatarUrl}
                  imageAlt={vendor.name}
                  title={vendor.name}
                  description={`${vendor.publicArea} · ${formatRating(vendor.rating)}`}
                  meta={<Status tone="success">Saved</Status>}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => toggleSaveVendor(vendor.id)}
                  aria-label={`Remove ${vendor.name} from saved kitchens`}
                >
                  Saved ✓
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Store />}
            title="No saved kitchens yet"
            description="Bookmark food businesses from their storefront to keep track of their specialties."
            action={
              <Button asChild>
                <Link href="/search">Find kitchens</Link>
              </Button>
            }
          />
        ),
    },
  ];

  return <SegmentedTabs items={dynamicTabs} />;
}
