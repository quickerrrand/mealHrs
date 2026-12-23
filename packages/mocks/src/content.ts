import { fail, ok, type PostRepository, type WeeklyPlanRepository } from "@mealhrs/contracts";
import { asDishId, asVendorId, ngn, type WeeklyMealPlan } from "@mealhrs/domain";
import { posts } from "./data";

/*
 * Preview fixtures for weekly meal plans and post social. Reads return clearly labelled data;
 * every write fails with a "nothing was saved" message so the preview never fakes a saved action.
 */

const previewOnly = (what: string) =>
  fail({ code: "unavailable", message: `${what}: not available in this frontend preview (no API connected). Nothing was saved.`, retryable: false });

export const previewWeeklyPlans: readonly WeeklyMealPlan[] = [
  {
    id: "wplan-preview-jollof",
    vendorId: asVendorId("vendor-amaka"),
    name: "Preview: weekday jollof lunches",
    description: "Preview plan: smoky jollof for lunch on Monday, Wednesday and Friday.",
    imageUrl: "/assets/hero-jollof.png",
    weeklyPrice: ngn(12000),
    status: "published",
    capacity: 20,
    enrollmentCutoffHours: 48,
    days: [1, 3, 5].map((dayOfWeek) => ({ dayOfWeek, items: [{ dishId: asDishId("dish-jollof-chicken"), portions: 1 }], fulfillmentStart: "12:00", fulfillmentEnd: "14:00" })),
    fulfillmentModes: ["delivery", "pickup"],
  },
];

export const weeklyPlanMocks: WeeklyPlanRepository = {
  listByVendor: async (vendorId) => ok(previewWeeklyPlans.filter((plan) => plan.vendorId === vendorId)),
  async get(planId) {
    const plan = previewWeeklyPlans.find((candidate) => candidate.id === planId);
    return plan ? ok(plan) : fail({ code: "not_found", message: "Plan was not found.", retryable: false });
  },
  listMine: async () => ok([]),
  request: async () => previewOnly("Requesting a weekly plan"),
  cancelRequest: async () => previewOnly("Cancelling a weekly plan request"),
  listVendorPlans: async () => ok(previewWeeklyPlans),
  createPlan: async () => previewOnly("Saving a weekly plan"),
  updatePlan: async () => previewOnly("Saving a weekly plan"),
  listVendorRequests: async () => ok([]),
  decideRequest: async () => previewOnly("Answering a weekly plan request"),
};

export const postMocks: PostRepository = {
  listVendorPosts: async () => ok([]),
  createPost: async () => previewOnly("Saving a post"),
  updatePost: async () => previewOnly("Saving a post"),
  deletePost: async () => previewOnly("Deleting a post"),
  async getSocial(postId) {
    const post = posts.find((candidate) => candidate.id === postId);
    if (!post) return fail({ code: "not_found", message: "Post was not found.", retryable: false });
    // Fixture counts only; no preview comments are invented.
    return ok({ likes: post.engagement.likes, liked: false, commentsCount: 0, comments: [] });
  },
  setLiked: async () => previewOnly("Liking posts"),
  addComment: async () => previewOnly("Commenting"),
  deleteComment: async () => previewOnly("Deleting comments"),
  setCommentReaction: async () => previewOnly("Reacting to comments"),
  hidePost: async () => previewOnly("Hiding posts"),
};
