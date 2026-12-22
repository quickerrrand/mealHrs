import { asDishId, asMealDropId, asOfferId, asSocialPostId, asVendorId, ngn } from "@mealhrs/domain";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VendorContentView } from "./vendor-content-view";

const dish = { id: asDishId("dish-1"), vendorId: asVendorId("vendor-1"), name: "Jollof", slug: "jollof", description: "Rice", category: "Rice", imageUrl: "/assets/hero-jollof.png", allergens: [], optionGroups: [] };
const offer = { id: asOfferId("offer-1"), dishId: dish.id, vendorId: dish.vendorId, orderingMode: "immediate" as const, price: ngn(3500), availability: { status: "available_now" as const, preparationEstimate: "25 min" }, availableFulfillment: ["pickup" as const] };
const record = { post: { id: asSocialPostId("post-1"), vendorId: dish.vendorId, caption: "Fresh jollof", publishedAt: "2026-12-17T10:00:00+01:00", media: { kind: "image" as const, src: dish.imageUrl, width: 640, height: 360, alt: dish.name }, linkedOfferId: offer.id, engagement: { likes: 0, comments: 0, saves: 0 } }, status: "published" as const };
const props = { httpMode: true, now: "2026-12-17T10:00:00+01:00", contentDrafts: [], menu: [{ dish, offer }], posts: [] };
afterEach(() => vi.unstubAllGlobals());

describe("saved vendor posts", () => {
  it("loads published posts and disables video publishing", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ items: [record] }));
    vi.stubGlobal("fetch", fetchMock);
    render(<VendorContentView {...props} />);
    expect(screen.getByRole("option", { name: /Short food video/ })).toBeDisabled();
    expect(screen.getByText(/Video upload and publishing are not available yet/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("tab", { name: "Published (1)" }));
    expect(screen.getByText("Fresh jollof")).toBeInTheDocument();
  });

  it("saves a draft and keeps the form on failure", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ items: [] }))
      .mockResolvedValueOnce(Response.json({ error: "Service unavailable" }, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<VendorContentView {...props} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Lunch today" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable"));
    expect(screen.getByLabelText("Caption")).toHaveValue("Lunch today");
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toMatchObject({ status: "draft", linkedOfferId: offer.id });
  });

  it("publishes and adds the server record to the list", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ items: [] }))
      .mockResolvedValueOnce(Response.json({ item: record }));
    vi.stubGlobal("fetch", fetchMock);
    render(<VendorContentView {...props} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Fresh jollof" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish post" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Published (1)" })).toBeInTheDocument());
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toMatchObject({ status: "published", linkedOfferId: offer.id });
  });

  it("sends WAT scheduling time with an explicit offset", async () => {
    const scheduled = { ...record, status: "scheduled" as const, scheduledAt: "2027-01-02T12:30:00+01:00" };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ items: [] }))
      .mockResolvedValueOnce(Response.json({ item: scheduled }));
    vi.stubGlobal("fetch", fetchMock);
    render(<VendorContentView {...props} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Next lunch" } });
    fireEvent.change(screen.getByLabelText("Publishing schedule"), { target: { value: "later" } });
    fireEvent.change(screen.getByLabelText("Publish date & time (WAT)"), { target: { value: "2027-01-02T12:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Schedule post" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toMatchObject({ status: "scheduled", scheduledAt: "2027-01-02T12:30:00+01:00" });
  });

  it("hides a saved post only after the server confirms it", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ items: [record] }))
      .mockResolvedValueOnce(Response.json({ error: "Cannot hide now" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ item: { ...record, status: "hidden" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<VendorContentView {...props} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Published (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Cannot hide now"));
    expect(screen.getByRole("tab", { name: "Published (1)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Published (0)" })).toBeInTheDocument());
    expect(JSON.parse(fetchMock.mock.calls[2]?.[1]?.body as string)).toMatchObject({ status: "hidden" });
  });

  it("shows due scheduled posts in Published", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ items: [{ ...record, status: "scheduled", scheduledAt: "2020-01-01T10:00:00+01:00" }] })));
    render(<VendorContentView {...props} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Published (1)" }));
    expect(screen.getByText("published", { selector: "span" })).toBeInTheDocument();
  });

  it("links a Meal Drop post to its own offer ID", async () => {
    const dropOfferId = asOfferId("drop-offer-1");
    const mealDrop = { id: asMealDropId("drop-1"), vendorId: dish.vendorId, slug: "weekend", name: "Weekend batch", description: "Lunch", imageUrl: dish.imageUrl, timezone: "Africa/Lagos" as const, cutoffAt: "2027-01-01T10:00:00+01:00", fulfillmentDate: "2027-01-02", fulfillmentWindow: "12:00–14:00", status: "open" as const, capacity: 20, remainingCapacity: 20, items: [{ dishId: dish.id, offerId: dropOfferId, quantityLimit: 3 }] };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ items: [] }))
      .mockResolvedValueOnce(Response.json({ item: { ...record, post: { ...record.post, linkedOfferId: dropOfferId } } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<VendorContentView {...props} mealDrops={[mealDrop]} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Linked meal"), { target: { value: dropOfferId } });
    fireEvent.change(screen.getByLabelText("Caption"), { target: { value: "Weekend lunch" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish post" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toMatchObject({ linkedOfferId: dropOfferId });
  });

  it("keeps an existing photo while clearing a post link", async () => {
    const unlinked = { ...record, post: { ...record.post, linkedOfferId: undefined } };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ items: [record] }))
      .mockResolvedValueOnce(Response.json({ item: unlinked }));
    vi.stubGlobal("fetch", fetchMock);
    render(<VendorContentView {...props} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Published (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Load in editor" }));
    fireEvent.change(screen.getByLabelText("Linked meal"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish post" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toMatchObject({ linkedOfferId: null, media: { src: dish.imageUrl } });
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("PATCH");
  });
});
