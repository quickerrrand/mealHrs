import { fireEvent, render, screen } from "@testing-library/react";
import type { VendorReviewsResponse } from "@mealhrs/contracts";
import { asAreaId, asVendorId, ngn, type Vendor } from "@mealhrs/domain";
import { describe, expect, it } from "vitest";
import { CustomerContextProvider } from "@/lib/customer-context";
import { VendorStorefrontProfile } from "./vendor-storefront-profile";

const sampleVendor: Vendor = {
  id: asVendorId("vendor-amaka"),
  slug: "amakas-kitchen",
  name: "Amaka's Kitchen",
  handle: "@amaka",
  description: "Authentic Nigerian party meals cooked fresh to order.",
  publicArea: "Ikotun",
  category: "Traditional",
  verified: true,
  rating: 4.8,
  reviewCount: 38,
  avatarUrl: "/assets/approved-reels-reference.png",
  coverUrl: "/assets/hero-jollof.png",
  acceptsOrders: true,
  fulfillmentModes: ["delivery", "pickup"],
};

const initialEligibility = {
  status: "eligible" as const,
  vendorId: sampleVendor.id,
  areaId: asAreaId("area-ikotun"),
  deliveryFee: ngn(1200),
  estimate: "35–50 min",
};

const noReviews: VendorReviewsResponse = { items: [], average: null, count: 0 };

const renderProfile = (reviews: VendorReviewsResponse | null = noReviews) =>
  render(
    <CustomerContextProvider initialAreaId={asAreaId("area-ikotun")} initialAreas={[{ id: asAreaId("area-ikotun"), name: "Ikotun", state: "Lagos" }]}>
      <VendorStorefrontProfile
        vendor={sampleVendor}
        eligibility={initialEligibility}
        initialMenu={[]}
        initialDrops={[]}
        now="2026-11-16T12:00:00+01:00"
        location="Ikotun"
        reviews={reviews}
      />
    </CustomerContextProvider>,
  );

describe("VendorStorefrontProfile", () => {
  it("uses compact profile tabs and keeps pickup details in About", () => {
    renderProfile();

    // Fulfillment mode remains visible in the social profile header.
    expect(screen.getByText(/delivery and pickup/i)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Posts" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText(/Collection details are shared/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "About" }));

    // Pickup details belong only to the About tab; the exact address is not public (M-20).
    expect(screen.getByText(/Collection details are shared after an eligible pickup order/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
  });

  it("never shows a sample review; empty reviews use the empty state", () => {
    renderProfile();
    fireEvent.click(screen.getByRole("tab", { name: "Reviews" }));
    expect(screen.queryByText(/Verified customer purchase/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Teni/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "No written reviews yet" })).toBeInTheDocument();
    expect(screen.getByText("No ratings yet")).toBeInTheDocument();
  });

  it("lists API reviews with the server average", () => {
    renderProfile({ items: [{ id: "r1", authorName: "Teni A.", rating: 4, comment: "Hot and tasty.", createdAt: "2026-11-14T14:30:00.000Z" }], average: 4, count: 1 });
    fireEvent.click(screen.getByRole("tab", { name: "Reviews" }));
    expect(screen.getByText("4.0 ★ · 1 review")).toBeInTheDocument();
    expect(screen.getByText("Teni A.")).toBeInTheDocument();
    expect(screen.getByLabelText("4 out of 5 stars")).toBeInTheDocument();
    expect(screen.getByText("Hot and tasty.")).toBeInTheDocument();
  });

  it("says when reviews could not be loaded instead of showing none", () => {
    renderProfile(null);
    fireEvent.click(screen.getByRole("tab", { name: "Reviews" }));
    expect(screen.getByText(/couldn.t load written reviews/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "No written reviews yet" })).not.toBeInTheDocument();
  });
});
