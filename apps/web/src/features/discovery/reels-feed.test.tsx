import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { asAreaId, asDishId, asOfferId, asVendorId, ngn } from "@mealhrs/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { CustomerContextProvider } from "@/lib/customer-context";
import { CustomerActivityProvider } from "@/lib/customer-activity-context";
import { ReelsFeed, type ReelFeeds } from "./reels-feed";
import { useCartStore } from "@/features/cart/cart-store";

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));

beforeAll(()=>{class Observer{observe(){} disconnect(){}};vi.stubGlobal("IntersectionObserver",Observer);});
const item={id:"post",vendor:{id:asVendorId("vendor-amaka"),name:"Amaka's Kitchen",handle:"@Amaka",slug:"amakas-kitchen",publicArea:"Ikotun",verified:true},caption:"Fresh food",media:{kind:"image" as const,src:"/assets/hero-jollof.png",width:960,height:1280,alt:"Jollof"},engagement:{likes:2,comments:1,saves:0},meal:{dishId:asDishId("dish"),offerId:asOfferId("offer"),name:"Jollof",imageUrl:"/assets/hero-jollof.png",price:ngn(3500),offerStatus:"available" as const}};
const feeds:ReelFeeds={"area-ikotun":{near_me:[item],following:[item],explore_nigeria:[item]},"area-egbe":{near_me:[item],following:[item],explore_nigeria:[item]},"area-ikeja":{near_me:[],following:[item],explore_nigeria:[item]}};
describe("ReelsFeed",()=>{it("toggles Follow state",()=>{render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"},{id:asAreaId("area-egbe"),name:"Egbe",state:"Lagos"},{id:asAreaId("area-ikeja"),name:"Ikeja",state:"Lagos"}]}><CustomerActivityProvider initialFollowedVendorIds={[]}><ReelsFeed feeds={feeds}/></CustomerActivityProvider></CustomerContextProvider>);const follow=screen.getByRole("button",{name:"Follow"});fireEvent.click(follow);expect(screen.getAllByRole("button",{name:"Following"}).find(button=>button.getAttribute("aria-pressed")==="true")).toBeDefined();});});
describe("Vendor customer view navigation",()=>{it("replaces the redundant bottom search with a direct Add dish action",()=>{render(<CustomerContextProvider initialIsVendorCustomerView initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={feeds}/></CustomerContextProvider>);const navigation=screen.getByRole("navigation",{name:"Customer navigation"});expect(screen.getByRole("link",{name:"Create"})).toHaveAttribute("href","/vendor/menu?create=dish");expect(navigation).not.toHaveTextContent("Search");});});
describe("Reels feed resilience",()=>{it("uses zero engagement for an incomplete API post",()=>{const incompleteItem={...item,engagement:undefined} as unknown as typeof item;const incompleteFeeds:ReelFeeds={"area-ikotun":{near_me:[incompleteItem],following:[incompleteItem],explore_nigeria:[incompleteItem]}};render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={incompleteFeeds}/></CustomerContextProvider>);expect(screen.getAllByText("0").length).toBeGreaterThan(0);});});
describe("Reels engagement",()=>{it("opens local comments, likes on double tap, and reacts to comments",()=>{render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={feeds}/></CustomerContextProvider>);fireEvent.doubleClick(document.querySelector("article")!);expect(screen.getByRole("button",{name:"Like"})).toHaveAttribute("aria-pressed","true");fireEvent.click(screen.getByRole("button",{name:"Comments"}));expect(screen.getByRole("heading",{name:"Join the conversation"})).toBeInTheDocument();fireEvent.change(screen.getByLabelText("Add a comment"),{target:{value:"Looks delicious"}});fireEvent.click(screen.getByRole("button",{name:"Post"}));expect(screen.getByText("Looks delicious")).toBeInTheDocument();const love=screen.getByRole("button",{name:"Love comment"});fireEvent.click(love);expect(love).toHaveAttribute("aria-pressed","true");expect(love).toHaveTextContent("1");});});
describe("Reels sharing",()=>{it("opens the share sheet with local contacts and actions",()=>{render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={feeds}/></CustomerContextProvider>);fireEvent.click(screen.getByRole("button",{name:"Share"}));expect(screen.getByRole("heading",{name:"Send this food story"})).toBeInTheDocument();expect(screen.getByRole("button",{name:/Amara/})).toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Repost"}));expect(screen.getByRole("status")).toHaveTextContent("Reposted in this frontend preview");});});
describe("Reels cart action",()=>{it("adds an immediate meal from the quick-order sheet",()=>{useCartStore.getState().clear();render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={feeds}/></CustomerContextProvider>);fireEvent.click(screen.getByRole("button",{name:/Jollof/}));fireEvent.click(screen.getByRole("button",{name:"Add to order"}));expect(useCartStore.getState().cart?.items[0]?.offerId).toBe(asOfferId("offer"));});});
describe("Live reel meal options", () => {
  it("requires options supplied by the API dish before quick ordering", () => {
    act(() => useCartStore.getState().clear());
    const liveItem = { ...item, meal: { ...item.meal, optionGroups: [{ id: "protein", name: "Protein", required: true, selection: "single" as const, choices: [{ id: "chicken", name: "Chicken", available: true, priceDelta: ngn(0) }] }] } };
    const liveFeeds: ReelFeeds = { "area-ikotun": { near_me: [liveItem], following: [], explore_nigeria: [liveItem] } };
    render(<CustomerContextProvider initialAreas={[{ id: asAreaId("area-ikotun"), name: "Ikotun", state: "Lagos" }]}><ReelsFeed feeds={liveFeeds} liveApi /></CustomerContextProvider>);
    fireEvent.click(screen.getByRole("button", { name: /Jollof/ }));
    expect(screen.getByRole("button", { name: "Add to order" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Chicken/ }));
    expect(screen.getByRole("button", { name: "Add to order" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Add to order" }));
    expect(useCartStore.getState().cart?.items[0]?.selectedOptions).toEqual([{ name: "Protein", value: "Chicken", priceDelta: ngn(0) }]);
  });
});
describe("Reels carousel",()=>{it("changes slides with dots and focused arrow keys",()=>{const carouselItem={...item,id:"carousel-post",media:{kind:"carousel" as const,items:[{kind:"image" as const,src:"/assets/hero-jollof.png",width:960,height:1280,alt:"First plate"},{kind:"image" as const,src:"/assets/hero-egusi.png",width:960,height:1280,alt:"Second plate"},{kind:"image" as const,src:"/assets/hero-jollof.png",width:960,height:1280,alt:"Third plate"}]}};const carouselFeeds:ReelFeeds={"area-ikotun":{near_me:[carouselItem],following:[carouselItem],explore_nigeria:[carouselItem]}};render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={carouselFeeds}/></CustomerContextProvider>);const region=screen.getByRole("group",{name:/Photo carousel, slide 1 of 3/});fireEvent.click(screen.getByRole("button",{name:"Show photo 2 of 3"}));expect(screen.getByRole("group",{name:/slide 2 of 3/})).toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Show photo 3 of 3"}));expect(screen.getByRole("group",{name:/slide 3 of 3/})).toBeInTheDocument();region.focus();fireEvent.keyDown(region,{key:"ArrowLeft"});expect(screen.getByRole("group",{name:/slide 2 of 3/})).toBeInTheDocument();});});
describe("Reels carousel swipe",()=>{it("changes slides on a horizontal swipe",()=>{const carouselItem={...item,id:"swipe-carousel",media:{kind:"carousel" as const,items:[{kind:"image" as const,src:"/assets/hero-jollof.png",width:960,height:1280,alt:"First plate"},{kind:"image" as const,src:"/assets/egusi-pounded-yam.png",width:960,height:1280,alt:"Second plate"}]}};const carouselFeeds:ReelFeeds={"area-ikotun":{near_me:[carouselItem],following:[carouselItem],explore_nigeria:[carouselItem]}};render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={carouselFeeds}/></CustomerContextProvider>);const region=screen.getByRole("group",{name:/Photo carousel, slide 1 of 2/});fireEvent.pointerDown(region,{clientX:220,clientY:120});fireEvent.pointerUp(region,{clientX:120,clientY:122});expect(screen.getByRole("group",{name:/Photo carousel, slide 2 of 2/})).toBeInTheDocument();});});

describe("Live social engagement", () => {
  it("loads server counts and saves a like through the API", async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => Response.json({
      likes: init?.method === "PUT" ? 3 : 2,
      liked: init?.method === "PUT",
      commentsCount: 1,
      comments: [{ id: "comment-1", author: "Teni", body: "Looks good", likes: 1, loves: 0, viewerReaction: null }],
    }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<CustomerContextProvider initialSessionUser={{ id: "user-1", name: "Teni", email: "teni@example.com", role: "customer", status: "active" }} initialAreas={[{ id: asAreaId("area-ikotun"), name: "Ikotun", state: "Lagos" }]}><ReelsFeed feeds={feeds} liveApi /></CustomerContextProvider>);
      await waitFor(() => expect(screen.getByRole("button", { name: "Like" })).toHaveAttribute("aria-pressed", "false"));
      fireEvent.click(screen.getByRole("button", { name: "Like" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Like" })).toHaveAttribute("aria-pressed", "true"));
      expect(fetchMock).toHaveBeenCalledWith("/api/discovery/posts/post/like", expect.objectContaining({ method: "PUT" }));
      fireEvent.click(screen.getByRole("button", { name: "Comments" }));
      expect(await screen.findByText("Looks good")).toBeInTheDocument();
    } finally { vi.stubGlobal("fetch", originalFetch); }
  });
  it("ignores a stale social read after a successful like", async () => {
    const originalFetch = globalThis.fetch;
    let finishRead: ((response: Response) => void) | undefined;
    const oldRead = new Promise<Response>((resolve) => { finishRead = resolve; });
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => init?.method === "PUT"
      ? Promise.resolve(Response.json({ likes: 3, liked: true, commentsCount: 0, comments: [] }))
      : oldRead);
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<CustomerContextProvider initialSessionUser={{ id: "user-1", name: "Teni", email: "teni@example.com", role: "customer", status: "active" }} initialAreas={[{ id: asAreaId("area-ikotun"), name: "Ikotun", state: "Lagos" }]}><ReelsFeed feeds={feeds} liveApi /></CustomerContextProvider>);
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/discovery/posts/post/social", expect.any(Object)));
      fireEvent.click(screen.getByRole("button", { name: "Like" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Like" })).toHaveAttribute("aria-pressed", "true"));
      await act(async () => { finishRead?.(Response.json({ likes: 2, liked: false, commentsCount: 0, comments: [] })); await oldRead; });
      expect(screen.getByRole("button", { name: "Like" })).toHaveAttribute("aria-pressed", "true");
    } finally { vi.stubGlobal("fetch", originalFetch); }
  });
  it("posts a comment and reacts to it through the API", async () => {
    const originalFetch = globalThis.fetch;
    let comments: Array<{ id: string; author: string; body: string; likes: number; loves: number; viewerReaction: "love" | null }> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") comments = [{ id: "comment-2", author: "Teni", body: "Freshly made", likes: 0, loves: 0, viewerReaction: null }];
      if (init?.method === "PUT") comments = [{ id: "comment-2", author: "Teni", body: "Freshly made", likes: 0, loves: 1, viewerReaction: "love" }];
      return Response.json({ likes: 2, liked: false, commentsCount: comments.length, comments });
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<CustomerContextProvider initialSessionUser={{ id: "user-1", name: "Teni", email: "teni@example.com", role: "customer", status: "active" }} initialAreas={[{ id: asAreaId("area-ikotun"), name: "Ikotun", state: "Lagos" }]}><ReelsFeed feeds={feeds} liveApi /></CustomerContextProvider>);
      fireEvent.click(screen.getByRole("button", { name: "Comments" }));
      fireEvent.change(screen.getByLabelText("Add a comment"), { target: { value: "Freshly made" } });
      fireEvent.click(screen.getByRole("button", { name: "Post" }));
      expect(await screen.findByText("Freshly made")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Love comment" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Love comment" })).toHaveAttribute("aria-pressed", "true"));
      expect(fetchMock).toHaveBeenCalledWith("/api/discovery/posts/post/comments", expect.objectContaining({ method: "POST" }));
      expect(fetchMock).toHaveBeenCalledWith("/api/discovery/posts/post/comments/comment-2/reaction", expect.objectContaining({ method: "PUT" }));
    } finally { vi.stubGlobal("fetch", originalFetch); }
  });
});
