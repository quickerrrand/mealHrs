"use server";

import { commentReactionInputSchema, postCommentInputSchema, type PostSocial } from "@mealhrs/contracts";
import { z } from "zod";
import { customerActionError, type CustomerActionResult } from "@/lib/customer-action-result";
import { repositories } from "@/lib/repositories";
import { getSessionUser } from "@/lib/session";

/* Likes, comments and comment reactions on stored posts; the API scopes every write to the signed-in user. */

const key = z.string().trim().min(1).max(160);
const signInFirst = { ok: false, message: "Sign in to like and comment on food stories." } as const;
const fallback = "We couldn't save that. Try again.";

export async function getPostSocialAction(postId: string): Promise<CustomerActionResult<PostSocial>> {
  const parsed = key.safeParse(postId);
  if (!parsed.success) return { ok: false, message: "This post can't be loaded." };
  const result = await repositories.posts.getSocial(parsed.data);
  return result.ok ? { ok: true, data: result.data } : customerActionError(result.error, "Food story reactions are unavailable right now.");
}

export async function setPostLikedAction(postId: string, liked: boolean): Promise<CustomerActionResult<PostSocial>> {
  if (!(await getSessionUser())) return signInFirst;
  const parsed = key.safeParse(postId);
  if (!parsed.success) return { ok: false, message: "This post can't be liked." };
  const result = await repositories.posts.setLiked(parsed.data, liked === true);
  return result.ok ? { ok: true, data: result.data } : customerActionError(result.error, fallback);
}

export async function addPostCommentAction(postId: string, body: string): Promise<CustomerActionResult<PostSocial>> {
  if (!(await getSessionUser())) return signInFirst;
  const parsed = z.object({ postId: key, input: postCommentInputSchema }).safeParse({ postId, input: { body } });
  if (!parsed.success) return { ok: false, message: "Write a comment of 1 to 280 characters." };
  const result = await repositories.posts.addComment(parsed.data.postId, parsed.data.input);
  return result.ok ? { ok: true, data: result.data } : customerActionError(result.error, fallback);
}

export async function deletePostCommentAction(postId: string, commentId: string): Promise<CustomerActionResult<PostSocial>> {
  if (!(await getSessionUser())) return signInFirst;
  const parsed = z.object({ postId: key, commentId: key }).safeParse({ postId, commentId });
  if (!parsed.success) return { ok: false, message: "This comment can't be deleted." };
  const result = await repositories.posts.deleteComment(parsed.data.postId, parsed.data.commentId);
  return result.ok ? { ok: true, data: result.data } : customerActionError(result.error, fallback);
}

export async function setCommentReactionAction(postId: string, commentId: string, reaction: "like" | "love" | null): Promise<CustomerActionResult<PostSocial>> {
  if (!(await getSessionUser())) return signInFirst;
  const parsed = z
    .object({ postId: key, commentId: key, reaction: commentReactionInputSchema.shape.reaction.nullable() })
    .safeParse({ postId, commentId, reaction });
  if (!parsed.success) return { ok: false, message: "That reaction isn't recognised." };
  const result = await repositories.posts.setCommentReaction(parsed.data.postId, parsed.data.commentId, parsed.data.reaction);
  return result.ok ? { ok: true, data: result.data } : customerActionError(result.error, fallback);
}
