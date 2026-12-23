import { asDishId, asMealDropId, asOfferId, asSocialPostId, asVendorId, ngn } from "@mealhrs/domain";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ savePostAction: vi.fn(), deletePostAction: vi.fn() }));
vi.mock("../post-actions", () => actions);

import { VendorContentView } from "./vendor-content-view";

const dish = { id: asDishId("dish-1"), vendorId: asVendorId("vendor-1"), name: "Jollof", slug: "jollof", description: "Rice", category: "Rice", imageUrl: "/assets/hero-jollof.png", allergens: [], optionGroups: [] };
const offer = { id: asOfferId("offer-1"), dishId: dish.id, vendorId: dish.vendorId, orderingMode: "immediate" as const, price: ngn(3500), availability: { status: "available_now" as const, preparationEstimate: "25 min" }, availableFulfillment: ["pickup" as const] };
const record = { hiddenByAdmin: false, post: { id: asSocialPostId("post-1"), vendorId: dish.vendorId, caption: "Fresh jollof", publishedAt: "2026-12-17T10:00:00+01:00", media: { kind: "image" as const, src: dish.imageUrl, width: 640, height: 360, alt: dish.name }, linkedOfferId: offer.id, engagement: { likes: 0, comments: 0, saves: 0 } }, status: "published" as const };
const props = { httpMode: true, now: "2026-12-17T10:00:00+01:00", contentDrafts: [], menu: [{ dish, offer }], posts: [] };
const failed = (message: string) => ({ ok: false, message });
const saved = (item: unknown) => ({ ok: true, data: item });
const sent = (call = 0) => actions.savePostAction.mock.calls[call] as [string | null, Record<string, unknown>];
beforeEach(() => Object.values(actions).forEach((fn) => fn.mockReset()));

describe("saved vendor posts", () => {
  it("loads published posts and disables video publishing", () => {
    render(<VendorContentView {...props} initialSavedPosts={[record]} />);
    expect(screen.getByRole("option", { name: /Short food video/ })).toBeDisabled();
    expect(screen.getByText(/Video upload and publishing are not available yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Published (1)" }));
    expect(screen.getByText("Fresh jollof")).toBeInTheDocument();
  });

  it("saves a draft and keeps the form on failure", async () => {
    actions.savePostAction.mockResolvedValue(failed("Service unavailable"));
    render(<VendorContentView {...props} />);
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Lunch today" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable"));
    expect(screen.getByLabelText("Caption")).toHaveValue("Lunch today");
    expect(sent()).toEqual([null, expect.objectContaining({ status: "draft", linkedOfferId: offer.id })]);
  });

  it("publishes and adds the server record to the list", async () => {
    actions.savePostAction.mockResolvedValue(saved(record));
    render(<VendorContentView {...props} />);
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Fresh jollof" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish post" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Published (1)" })).toBeInTheDocument());
    expect(sent()[1]).toMatchObject({ status: "published", linkedOfferId: offer.id });
  });

  it("sends WAT scheduling time with an explicit offset", async () => {
    actions.savePostAction.mockResolvedValue(saved({ ...record, status: "scheduled", scheduledAt: "2027-01-02T12:30:00+01:00" }));
    render(<VendorContentView {...props} />);
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Next lunch" } });
    fireEvent.change(screen.getByLabelText("Publishing schedule"), { target: { value: "later" } });
    fireEvent.change(screen.getByLabelText("Publish date & time (WAT)"), { target: { value: "2027-01-02T12:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Schedule post" }));
    await waitFor(() => expect(actions.savePostAction).toHaveBeenCalledTimes(1));
    expect(sent()[1]).toMatchObject({ status: "scheduled", scheduledAt: "2027-01-02T12:30:00+01:00" });
  });

  it("hides a saved post only after the server confirms it", async () => {
    actions.savePostAction.mockResolvedValueOnce(failed("Cannot hide now")).mockResolvedValueOnce(saved({ ...record, status: "hidden" }));
    render(<VendorContentView {...props} initialSavedPosts={[record]} />);
    fireEvent.click(screen.getByRole("tab", { name: "Published (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Cannot hide now"));
    expect(screen.getByRole("tab", { name: "Published (1)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Published (0)" })).toBeInTheDocument());
    expect(sent(1)).toEqual(["post-1", expect.objectContaining({ status: "hidden" })]);
  });

  it("deletes a saved post only after the server confirms it", async () => {
    actions.deletePostAction.mockResolvedValueOnce(failed("Try again.")).mockResolvedValueOnce(saved(null));
    render(<VendorContentView {...props} initialSavedPosts={[record]} />);
    fireEvent.click(screen.getByRole("tab", { name: "Published (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete post: Fresh jollof" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Try again."));
    expect(screen.getByRole("tab", { name: "Published (1)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete post: Fresh jollof" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Published (0)" })).toBeInTheDocument());
    expect(actions.deletePostAction).toHaveBeenLastCalledWith("post-1");
  });

  it("labels a post hidden by MealHrs and does not count it as published", () => {
    render(<VendorContentView {...props} initialSavedPosts={[{ ...record, hiddenByAdmin: true }]} />);
    expect(screen.getByRole("tab", { name: "Published (0)" })).toBeInTheDocument();
  });

  it("shows due scheduled posts in Published", () => {
    render(<VendorContentView {...props} initialSavedPosts={[{ ...record, status: "scheduled", scheduledAt: "2020-01-01T10:00:00+01:00" }]} />);
    fireEvent.click(screen.getByRole("tab", { name: "Published (1)" }));
    expect(screen.getByText("published", { selector: "span" })).toBeInTheDocument();
  });

  it("links a Meal Drop post to its own offer ID", async () => {
    const dropOfferId = asOfferId("drop-offer-1");
    const mealDrop = { id: asMealDropId("drop-1"), vendorId: dish.vendorId, slug: "weekend", name: "Weekend batch", description: "Lunch", imageUrl: dish.imageUrl, timezone: "Africa/Lagos" as const, cutoffAt: "2027-01-01T10:00:00+01:00", fulfillmentDate: "2027-01-02", fulfillmentWindow: "12:00–14:00", status: "open" as const, capacity: 20, remainingCapacity: 20, items: [{ dishId: dish.id, offerId: dropOfferId, quantityLimit: 3 }] };
    actions.savePostAction.mockResolvedValue(saved({ ...record, post: { ...record.post, linkedOfferId: dropOfferId } }));
    render(<VendorContentView {...props} mealDrops={[mealDrop]} />);
    fireEvent.change(screen.getByLabelText("Linked meal"), { target: { value: dropOfferId } });
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Weekend lunch" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish post" }));
    await waitFor(() => expect(actions.savePostAction).toHaveBeenCalledTimes(1));
    expect(sent()[1]).toMatchObject({ linkedOfferId: dropOfferId });
  });

  it("keeps an existing photo while clearing a post link", async () => {
    actions.savePostAction.mockResolvedValue(saved({ ...record, post: { ...record.post, linkedOfferId: undefined } }));
    render(<VendorContentView {...props} initialSavedPosts={[record]} />);
    fireEvent.click(screen.getByRole("tab", { name: "Published (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Load in editor" }));
    fireEvent.change(screen.getByLabelText("Linked meal"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish post" }));
    await waitFor(() => expect(actions.savePostAction).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual(["post-1", expect.objectContaining({ linkedOfferId: null, media: expect.objectContaining({ src: dish.imageUrl }) })]);
  });
});
