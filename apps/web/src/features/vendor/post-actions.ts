"use server";

import { vendorPostInputSchema, vendorPostPatchSchema, type VendorPostRecord } from "@mealhrs/contracts";
import { refresh } from "next/cache";
import { z } from "zod";
import { fromRepositoryError, fromZodError, type ActionResult } from "@/components/action-feedback";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

/* Stored vendor posts. The API checks the kitchen is approved, owns the post, and its image hosts and links. */

const id = z.string().trim().min(1).max(160);

export async function savePostAction(postId: string | null, input: unknown): Promise<ActionResult<VendorPostRecord>> {
  await requireRole("vendor");
  let result;
  if (postId === null) {
    const parsed = vendorPostInputSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    result = await repositories.posts.createPost(parsed.data);
  } else {
    const parsed = z.object({ postId: id, patch: vendorPostPatchSchema }).safeParse({ postId, patch: input });
    if (!parsed.success) return fromZodError(parsed.error);
    result = await repositories.posts.updatePost(parsed.data.postId, parsed.data.patch);
  }
  if (!result.ok) return fromRepositoryError(result.error);
  refresh();
  return { ok: true, data: result.data };
}

export async function deletePostAction(postId: string): Promise<ActionResult<null>> {
  await requireRole("vendor");
  const parsed = id.safeParse(postId);
  if (!parsed.success) return fromZodError(parsed.error);
  const result = await repositories.posts.deletePost(parsed.data);
  if (!result.ok) return fromRepositoryError(result.error);
  refresh();
  return { ok: true, data: null };
}
