"use client";

import type { VendorDashboardSnapshot, VendorPostInsight } from "@mealhrs/domain";
import type { VendorPostInput, VendorPostRecord, VendorPostResponse, VendorPostsResponse, VendorPostUpdate } from "@mealhrs/contracts";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import styles from "./vendor-operations.module.css";

type ContentTab = "composer" | "published" | "drafts";
type UploadState = "idle" | "ready" | "failed";

type LocalPostItem = Readonly<{
  id: string;
  caption: string;
  mediaKind: "video" | "image" | "carousel";
  imageUrl: string;
  linkedDishName: string;
  status: "published" | "draft" | "scheduled" | "hidden";
  linkedOfferId?: string | undefined;
  scheduledFor?: string | undefined;
  views: number;
  mealClicks: number;
  ordersAttributed: number;
  comments: readonly { id: string; author: string; body: string; createdAt: string }[];
}>;

export function VendorContentView({
  contentDrafts,
  menu,
  mealDrops = [],
  posts,
  postInsights = [],
  httpMode = false,
  now = "",
}: Readonly<
  Pick<VendorDashboardSnapshot, "contentDrafts" | "menu" | "posts"> & {
    postInsights?: readonly VendorPostInsight[];
    mealDrops?: VendorDashboardSnapshot["mealDrops"];
    httpMode?: boolean;
    now?: string;
  }
>) {
  const [tab, setTab] = useState<ContentTab>("composer");
  const initialCaption = httpMode ? "" : contentDrafts[0]?.caption ?? "";
  const [caption, setCaption] = useState(initialCaption);
  const [offerId, setOfferId] = useState((httpMode ? undefined : contentDrafts[0]?.linkedOfferId) ?? menu[0]?.offer.id ?? "");
  const [mediaKind, setMediaKind] = useState<"video" | "image" | "carousel">(httpMode ? "image" : "video");
  const [photoUrl, setPhotoUrl] = useState(menu[0]?.dish.imageUrl ?? "");
  const [carouselImageUrls, setCarouselImageUrls] = useState<readonly string[]>([]);
  const [tags, setTags] = useState("jollof, lunch, ikotun");
  const [publishSchedule, setPublishSchedule] = useState<"now" | "later">("now");
  const [scheduledAt, setScheduledAt] = useState("");
  const [uploadState, setUploadState] = useState<UploadState>("ready");
  const [published, setPublished] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [savedPosts, setSavedPosts] = useState<readonly VendorPostRecord[]>([]);
  const [loading, setLoading] = useState(httpMode);
  const [listError, setListError] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const linkedMenu = useMemo(() => [...menu, ...mealDrops.flatMap((drop) => drop.items.flatMap((item) => {
    const source = menu.find((entry) => entry.dish.id === item.dishId);
    return source ? [{ dish: source.dish, offer: { ...source.offer, id: item.offerId, orderingMode: "meal_drop" as const } }] : [];
  }))], [menu, mealDrops]);

  const [library, setLibrary] = useState<readonly LocalPostItem[]>(() => {
    const publishedEntries: LocalPostItem[] = posts.map((post) => {
      const linkedEntry = menu.find(({ offer }) => offer.id === post.linkedOfferId);
      const insight = postInsights.find((item) => item.postId === post.id);
      return {
        id: post.id,
        caption: post.caption,
        mediaKind: post.media.kind,
        imageUrl: post.media.kind === "carousel" ? post.media.items[0]?.src ?? "/assets/hero-jollof.png" : post.media.kind === "video" ? post.media.poster ?? post.media.src : post.media.src,
        linkedDishName: linkedEntry?.dish.name ?? "Kitchen menu",
        status: "published",
        linkedOfferId: post.linkedOfferId,
        views: insight?.views ?? 1200,
        mealClicks: insight?.mealClicks ?? 84,
        ordersAttributed: insight?.ordersAttributed ?? 5,
        comments: insight?.comments ?? [],
      };
    });
    const draftEntries: LocalPostItem[] = contentDrafts.map((draft) => {
      const linkedEntry = menu.find(({ offer }) => offer.id === draft.linkedOfferId);
      return {
        id: draft.id,
        caption: draft.caption,
        mediaKind: "image",
        imageUrl: linkedEntry?.dish.imageUrl ?? "/assets/hero-jollof.png",
        linkedDishName: linkedEntry?.dish.name ?? "Unlinked",
        status: draft.status,
        linkedOfferId: draft.linkedOfferId,
        views: 0,
        mealClicks: 0,
        ordersAttributed: 0,
        comments: [],
      };
    });
    return [...publishedEntries, ...draftEntries];
  });

  useEffect(() => {
    if (!httpMode) return;
    let active = true;
    void fetch("/api/vendor/posts", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load saved posts.");
        return response.json() as Promise<VendorPostsResponse>;
      })
      .then(({ items }) => { if (active) { setSavedPosts(items); setListError(""); } })
      .catch(() => { if (active) setListError("Could not refresh saved posts. Try again later."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [httpMode]);

  const savedLibrary: readonly LocalPostItem[] = savedPosts.map(({ post, status, scheduledAt }) => {
    const linkedEntry = linkedMenu.find(({ offer }) => offer.id === post.linkedOfferId);
    const insight = postInsights.find((item) => item.postId === post.id);
    return {
      id: post.id, caption: post.caption, mediaKind: post.media.kind,
      imageUrl: post.media.kind === "carousel" ? post.media.items[0]?.src ?? "/assets/hero-jollof.png" : post.media.kind === "video" ? post.media.poster ?? post.media.src : post.media.src,
      linkedDishName: linkedEntry?.dish.name ?? "Unlinked", linkedOfferId: post.linkedOfferId,
      status, scheduledFor: scheduledAt, views: insight?.views ?? 0,
      mealClicks: insight?.mealClicks ?? 0, ordersAttributed: insight?.ordersAttributed ?? 0,
      comments: insight?.comments ?? [],
    };
  });

  const visibleLibrary = httpMode ? savedLibrary : library;

  const linked = useMemo(() => linkedMenu.find(({ offer }) => offer.id === offerId), [linkedMenu, offerId]);
  const previewAssets = useMemo(() => menu.flatMap(({ dish }) => (dish.imageUrls?.length ? dish.imageUrls : [dish.imageUrl]).map((imageUrl, index) => ({ id: `${dish.id}-${index}`, imageUrl, name: index ? `${dish.name} · photo ${index + 1}` : dish.name }))), [menu]);
  const toggleCarouselAsset = (imageUrl: string) => {
    setCarouselImageUrls((current) => current.includes(imageUrl)
      ? current.filter((url) => url !== imageUrl)
      : current.length < 4 ? [...current, imageUrl] : current);
  };

  const requestPost = async (input: VendorPostInput | VendorPostUpdate, id?: string) => {
    const response = await fetch(`/api/vendor/posts${id ? `/${encodeURIComponent(id)}` : ""}`, {
      method: id ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { error?: string | { message?: string } };
      throw new Error(typeof payload.error === "string" ? payload.error : payload.error?.message || "Could not save post. Try again.");
    }
    const payload = await response.json() as VendorPostResponse;
    if (!payload.item?.post?.id) throw new Error("The server did not return the saved post.");
    setSavedPosts((current) => [payload.item, ...current.filter((entry) => entry.post.id !== payload.item.post.id)]);
    return payload.item;
  };

  const saveHttpPost = async (status: VendorPostInput["status"]) => {
    if (saving) return;
    setFormError("");
    if (!caption.trim()) { setFormError("Add a caption before saving."); return; }
    if (mediaKind === "video") { setFormError("Video upload and publishing are not available yet."); return; }
    if (mediaKind === "carousel" && carouselImageUrls.length < 2) { setFormError("Select 2–4 photos for a carousel."); return; }
    const source = photoUrl;
    if (mediaKind === "image" && !source) { setFormError("Choose a meal with a photo."); return; }
    const scheduledIso = scheduledAt ? `${scheduledAt}:00+01:00` : "";
    if (status === "scheduled" && (!scheduledAt || Number.isNaN(Date.parse(scheduledIso)) || Date.parse(scheduledIso) <= Date.now())) {
      setFormError("Choose a future publish date and time in WAT."); return;
    }
    const asset = (src: string) => ({ kind: "image" as const, src, width: 640, height: 360, alt: linked?.dish.name ?? "Food photograph" });
    const input: VendorPostInput = {
      caption: caption.trim(),
      media: mediaKind === "carousel" ? { kind: "carousel", items: carouselImageUrls.map(asset) } : asset(source!),
      ...(offerId ? { linkedOfferId: offerId } : {}), status,
      ...(status === "scheduled" ? { scheduledAt: scheduledIso } : {}),
    };
    setSaving(true);
    try {
      await requestPost(editingId ? { ...input, linkedOfferId: offerId || null } : input, editingId ?? undefined);
      setPublished(status === "published");
      setFeedback(status === "draft" ? "Draft saved." : status === "scheduled" ? "Post scheduled." : "Post published.");
      setEditingId(null);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not save post. Try again.");
    } finally { setSaving(false); }
  };

  const changeSavedStatus = async (item: LocalPostItem, status: VendorPostInput["status"]) => {
    setFormError("");
    setSaving(true);
    try {
      const record = savedPosts.find((entry) => entry.post.id === item.id);
      if (!record || record.post.media.kind === "video") throw new Error("This post cannot be changed here.");
      const media = record.post.media.kind === "carousel" ? { kind: "carousel" as const, items: [...record.post.media.items] } : record.post.media;
      await requestPost({ caption: record.post.caption, media,
        ...(record.post.linkedOfferId ? { linkedOfferId: record.post.linkedOfferId } : {}), status }, item.id);
      setFeedback(status === "hidden" ? "Post hidden." : "Post published.");
    } catch (error) { setFormError(error instanceof Error ? error.message : "Could not update post."); }
    finally { setSaving(false); }
  };

  const handleSaveDraft = () => {
    setPublished(false);
    setFeedback("Draft saved for this frontend preview only.");
  };

  const handlePublishPreview = () => {
    if (!caption.trim() || uploadState === "failed" || (mediaKind === "carousel" && carouselImageUrls.length < 2)) return;
    setPublished(true);
    const nextPost: LocalPostItem = {
      id: `preview-post-${Date.now()}`,
      caption: caption.trim(),
      mediaKind,
      imageUrl: mediaKind === "carousel" ? carouselImageUrls[0] ?? linked?.dish.imageUrl ?? "/assets/hero-jollof.png" : linked?.dish.imageUrl ?? "/assets/hero-jollof.png",
      linkedDishName: linked?.dish.name ?? "Unlinked",
      status: publishSchedule === "later" ? "scheduled" : "published",
      ...(publishSchedule === "later" && scheduledAt ? { scheduledFor: scheduledAt } : {}),
      views: 0,
      mealClicks: 0,
      ordersAttributed: 0,
      comments: [],
    };
    setLibrary((current) => [nextPost, ...current]);
    setFeedback(
      publishSchedule === "later"
        ? "Post added to Scheduled in this frontend preview."
        : "Food story added to Published list in this preview.",
    );
  };

  const postReply = (postId: string) => {
    const body = (replyDraft[postId] ?? "").trim();
    if (!body) return;
    setLibrary((current) =>
      current.map((item) =>
        item.id === postId
          ? {
              ...item,
              comments: [
                ...item.comments,
                { id: `reply-${Date.now()}`, author: "Kitchen (preview)", body, createdAt: "Just now" },
              ],
            }
          : item,
      ),
    );
    setReplyDraft((current) => ({ ...current, [postId]: "" }));
    setFeedback("Reply added in this frontend preview.");
  };

  const isPublic = (item: LocalPostItem) => item.status === "published" || (httpMode && item.status === "scheduled" && Boolean(item.scheduledFor) && Date.parse(item.scheduledFor ?? "") <= Date.parse(now));
  const publishedItems = visibleLibrary.filter(isPublic);
  const draftItems = visibleLibrary.filter((item) => !isPublic(item));

  return (
    <div>
      <header className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Food content</p>
          <h1>Reels and posts</h1>
          <p>Create food stories, link dishes or pre-order batches, manage drafts, and review engagement.</p>
        </div>
      </header>

      {feedback ? (
        <p className={styles.feedback} role="status">
          {feedback}
        </p>
      ) : null}
      {formError ? <Notice tone="danger">{formError}</Notice> : null}
      {httpMode && listError ? <Notice tone="danger">{listError}</Notice> : null}
      {httpMode && loading ? <p role="status">Loading saved posts…</p> : null}

      <div className={styles.tabs} role="tablist" aria-label="Content views">
        {(
          [
            { id: "composer", label: "Create post" },
            { id: "published", label: `Published (${publishedItems.length})` },
            { id: "drafts", label: `Drafts & Scheduled (${draftItems.length})` },
          ] as const
        ).map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {tab === "composer" ? (
        <div className={styles.contentGrid}>
          <section className={`card ${styles.editor}`} aria-label="Content editor">
            <div className={styles.menuFormGrid}>
              <label className={styles.field}>
                <span>Media format</span>
                <select
                  value={mediaKind}
                  onChange={(event) => setMediaKind(event.target.value as "video" | "image" | "carousel")}
                >
                  <option value="video" disabled={httpMode}>Short food video (Reel)</option>
                  <option value="image">Food photograph</option>
                  <option value="carousel">Photo carousel</option>
                </select>
              </label>
              {!httpMode ? <label className={styles.field}>
                <span>Media upload state preview</span>
                <select
                  value={uploadState}
                  onChange={(event) => setUploadState(event.target.value as UploadState)}
                >
                  <option value="ready">Processed &amp; thumbnail ready</option>
                  <option value="failed">Simulate upload failure</option>
                </select>
              </label> : <p>Choose an existing dish photo. Video upload and publishing are not available yet.</p>}
            </div>

            {mediaKind === "carousel" ? (
              <fieldset className={styles.field}>
                <legend>Select 2–4 existing {httpMode ? "dish" : "preview"} photos</legend>
                <span>{httpMode ? "These existing dish photos will be used for the saved post." : "These preview assets are not uploaded or saved."}</span>
                <div className={styles.carouselAssets}>
                  {previewAssets.map((dish) => (
                    <label key={dish.id} className={styles.carouselAsset}>
                      <input type="checkbox" checked={carouselImageUrls.includes(dish.imageUrl)} onChange={() => toggleCarouselAsset(dish.imageUrl)} disabled={!carouselImageUrls.includes(dish.imageUrl) && carouselImageUrls.length >= 4} />
                      <Image src={dish.imageUrl} alt="" width={88} height={64} />
                      <span>{dish.name}</span>
                    </label>
                  ))}
                </div>
                <span aria-live="polite">{carouselImageUrls.length} of 2–4 photos selected</span>
              </fieldset>
            ) : null}

            {uploadState === "failed" ? (
              <Notice tone="danger">
                Upload failed in this preview. Your draft is preserved—retry without losing caption or dish link.{" "}
                <Button size="sm" variant="secondary" type="button" onClick={() => setUploadState("ready")}>
                  Retry upload
                </Button>
              </Notice>
            ) : null}

            <label className={styles.field}>
              <span>Caption</span>
              <textarea
                value={caption}
                maxLength={280}
                onChange={(event) => {
                  setCaption(event.target.value);
                  setPublished(false);
                }}
                placeholder="Tell customers what is fresh today"
              />
            </label>

            <div className={styles.menuFormGrid}>
              <label className={styles.field}>
                <span>Linked meal</span>
                <select
                  value={offerId}
                  onChange={(event) => {
                    setOfferId(event.target.value);
                    setPublished(false);
                  }}
                >
                  {httpMode ? <option value="">No linked meal</option> : null}
                  {linkedMenu.map(({ dish, offer }) => (
                    <option key={offer.id} value={offer.id}>
                      {dish.name} · {offer.orderingMode === "immediate" ? "Available now" : "Pre-order batch"}
                    </option>
                  ))}
                </select>
              </label>
              {httpMode && mediaKind === "image" ? <label className={styles.field}>
                <span>Existing dish photo</span>
                <select value={photoUrl} onChange={(event) => setPhotoUrl(event.target.value)}>
                  {!previewAssets.some((asset) => asset.imageUrl === photoUrl) && photoUrl ? <option value={photoUrl}>Current post photo</option> : null}
                  {previewAssets.map((asset) => <option key={asset.id} value={asset.imageUrl}>{asset.name}</option>)}
                </select>
              </label> : null}
              {!httpMode ? <label className={styles.field}>
                <span>Food tags</span>
                <input
                  value={tags}
                  onChange={(event) => setTags(event.target.value)}
                  placeholder="e.g. jollof, smoky, lunch"
                />
              </label> : null}
            </div>

            <div className={styles.menuFormGrid}>
              <label className={styles.field}>
                <span>Publishing schedule</span>
                <select
                  value={publishSchedule}
                  onChange={(event) => setPublishSchedule(event.target.value as "now" | "later")}
                >
                  <option value="now">Publish immediately</option>
                  <option value="later">Schedule publication</option>
                </select>
              </label>
              {publishSchedule === "later" ? (
                <label className={styles.field}>
                  <span>Publish date &amp; time (WAT)</span>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(event) => setScheduledAt(event.target.value)}
                  />
                </label>
              ) : null}
            </div>

            <div className={styles.actionGroup}>
              <Button variant="secondary" type="button" disabled={saving} onClick={() => { if (httpMode) { void saveHttpPost("draft"); return; } handleSaveDraft(); }}>
                Save draft
              </Button>
              <Button
                type="button"
                disabled={saving || !caption.trim() || uploadState === "failed" || (mediaKind === "carousel" && carouselImageUrls.length < 2) || (httpMode && mediaKind === "video")}
                onClick={() => { if (httpMode) { void saveHttpPost(publishSchedule === "later" ? "scheduled" : "published"); return; } handlePublishPreview(); }}
              >
                {saving ? "Saving…" : publishSchedule === "later" ? httpMode ? "Schedule post" : "Schedule preview" : httpMode ? "Publish post" : "Publish preview"}
              </Button>
            </div>

            {published ? <Status tone="success">{httpMode ? "Published" : "Published in this frontend preview"}</Status> : null}
          </section>

          <aside className={`card ${styles.preview}`}>
            {(mediaKind === "image" && httpMode ? photoUrl : linked?.dish.imageUrl) ? <Image src={mediaKind === "carousel" ? carouselImageUrls[0] ?? linked?.dish.imageUrl ?? "" : httpMode && mediaKind === "image" ? photoUrl : linked?.dish.imageUrl ?? ""} alt={linked?.dish.name ?? "Food photograph"} width={640} height={360} /> : null}
            <div>
              <div className="cluster">
                <Status tone={published ? "success" : "neutral"}>
                  {published ? httpMode ? "Published" : "Published preview" : publishSchedule === "later" ? "Scheduled preview" : "Draft preview"}
                </Status>
                <span className={styles.previewPill}>{mediaKind === "video" ? "Short video" : mediaKind === "carousel" ? `Photo carousel (${carouselImageUrls.length})` : "Photo"}</span>
              </div>
              <h2>{caption || "Your caption will appear here"}</h2>
              <p>{linked?.dish.name ?? "Choose a meal to link this post"}</p>
              <div className={styles.previewMeta}>
                <span>{publishedItems.length} active post{publishedItems.length === 1 ? "" : "s"}</span>
                <span>{linked?.offer.orderingMode === "meal_drop" ? "Pre-order" : "Available now"}</span>
                <span>Note: Checkout rules always override post tags</span>
              </div>
            </div>
          </aside>
        </div>
      ) : (
        <section className={styles.list} aria-label={tab === "published" ? "Published food posts" : "Drafts and scheduled posts"}>
          {!loading && (tab === "published" ? publishedItems : draftItems).length === 0 ? <p>No {tab === "published" ? "published posts" : "drafts or scheduled posts"} yet.</p> : null}
          {(tab === "published" ? publishedItems : draftItems).map((item) => (
            <article className={`card ${styles.postLibraryCard}`} key={item.id}>
              <Image src={item.imageUrl} alt={item.linkedDishName} width={192} height={164} />
              <div>
                <div className="cluster">
                  <Status tone={isPublic(item) ? "success" : "warning"}>{isPublic(item) ? "published" : item.status}</Status>
                  <span className={styles.previewPill}>{item.mediaKind}</span>
                  <span className={styles.reference}>{item.linkedDishName}</span>
                </div>
                <h2 style={{ fontSize: "0.92rem", margin: "7px 0 4px" }}>{item.caption}</h2>
                {item.scheduledFor ? <p className="vendor-muted">Scheduled (WAT): {new Date(item.scheduledFor).toLocaleString("en-NG", { timeZone: "Africa/Lagos" })}</p> : null}
                <div className={styles.postStats}>
                  <span>{item.views.toLocaleString("en-NG")} views</span>
                  <span>{item.mealClicks} meal clicks</span>
                  <span>{item.ordersAttributed} attributed orders</span>
                </div>
                {item.comments.length > 0 ? (
                  <div className={styles.commentBox}>
                    {item.comments.map((comment) => (
                      <div className={styles.commentItem} key={comment.id}>
                        <strong>{comment.author}</strong> · <span>{comment.createdAt}</span>
                        <p style={{ margin: "3px 0 0" }}>{comment.body}</p>
                      </div>
                    ))}
                    <form
                      className="cluster"
                      onSubmit={(event) => {
                        event.preventDefault();
                        postReply(item.id);
                      }}
                    >
                      <input
                        aria-label={`Reply on ${item.linkedDishName}`}
                        value={replyDraft[item.id] ?? ""}
                        onChange={(event) =>
                          setReplyDraft((current) => ({ ...current, [item.id]: event.target.value }))
                        }
                        placeholder="Reply to customer comment…"
                        style={{
                          flex: 1,
                          minWidth: 160,
                          padding: "7px 10px",
                          border: "1px solid var(--color-line)",
                          borderRadius: 8,
                          fontSize: "0.7rem",
                        }}
                      />
                      <Button size="sm" variant="secondary" type="submit">
                        Reply
                      </Button>
                    </form>
                  </div>
                ) : null}
              </div>
              <div className={styles.actionGroup}>
                <Button
                  size="sm"
                  variant="secondary"
                  type="button"
                  onClick={() => {
                    setCaption(item.caption);
                    if (httpMode) {
                      const record = savedPosts.find((entry) => entry.post.id === item.id);
                      if (record) {
                        setEditingId(item.id);
                        setOfferId(record.post.linkedOfferId ?? "");
                        setMediaKind(record.post.media.kind);
                        setPhotoUrl(record.post.media.kind === "image" ? record.post.media.src : linkedMenu.find(({ offer }) => offer.id === record.post.linkedOfferId)?.dish.imageUrl ?? "");
                        setCarouselImageUrls(record.post.media.kind === "carousel" ? record.post.media.items.map((asset) => asset.src) : []);
                        setPublishSchedule(record.status === "scheduled" ? "later" : "now");
                        setScheduledAt(record.scheduledAt ? new Date(record.scheduledAt).toLocaleString("sv-SE", { timeZone: "Africa/Lagos" }).replace(" ", "T").slice(0, 16) : "");
                        setFormError("");
                      }
                    }
                    setTab("composer");
                  }}
                >
                  Load in editor
                </Button>
                {httpMode && isPublic(item) ? <Button size="sm" variant="secondary" type="button" disabled={saving} onClick={() => void changeSavedStatus(item, "hidden")}>Hide</Button> : null}
                {httpMode && !isPublic(item) ? <Button size="sm" variant="secondary" type="button" disabled={saving} onClick={() => void changeSavedStatus(item, "published")}>Publish</Button> : null}
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
