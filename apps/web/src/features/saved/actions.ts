"use server";

import { asVendorId } from "@mealhrs/domain";
import { z } from "zod";
import { customerActionError, type CustomerActionResult } from "@/lib/customer-action-result";
import { repositories } from "@/lib/repositories";
import { getSessionUser } from "@/lib/session";

const key = z.string().trim().min(1).max(160);
const signInFirst = { ok: false, message: "Sign in to save posts and follow kitchens." } as const;

export type SocialState = Readonly<{ savedPostIds: readonly string[]; followedVendorIds: readonly string[] }>;

/** The signed-in user's saved posts and follows from the API; empty when signed out. */
export async function getSocialStateAction(): Promise<CustomerActionResult<SocialState>> {
  if (!(await getSessionUser())) return { ok: true, data: { savedPostIds: [], followedVendorIds: [] } };
  const [saved, followed] = await Promise.all([repositories.discovery.getSavedPosts(), repositories.discovery.getFollowedVendors()]);
  if (!saved.ok) return customerActionError(saved.error, "We couldn't load your saved posts.");
  if (!followed.ok) return customerActionError(followed.error, "We couldn't load the kitchens you follow.");
  return { ok: true, data: { savedPostIds: saved.data.map((item) => item.post.id), followedVendorIds: followed.data.map((vendor) => vendor.id) } };
}

export async function setPostSavedAction(postId: string, saved: boolean): Promise<CustomerActionResult> {
  if (!(await getSessionUser())) return signInFirst;
  const parsed = key.safeParse(postId);
  if (!parsed.success) return { ok: false, message: "This post can't be saved." };
  const result = await repositories.customer.setPostSaved(parsed.data, saved);
  return result.ok ? { ok: true, data: null } : customerActionError(result.error, saved ? "We couldn't save this post. Try again." : "We couldn't remove this post. Try again.");
}

export async function setVendorFollowedAction(vendorId: string, following: boolean): Promise<CustomerActionResult> {
  if (!(await getSessionUser())) return signInFirst;
  const parsed = key.safeParse(vendorId);
  if (!parsed.success) return { ok: false, message: "This kitchen can't be followed." };
  const result = await repositories.customer.setVendorFollowed(asVendorId(parsed.data), following);
  return result.ok ? { ok: true, data: null } : customerActionError(result.error, following ? "We couldn't follow this kitchen. Try again." : "We couldn't unfollow this kitchen. Try again.");
}
