import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { asAreaId, asDishId, asOfferId, asVendorId, ngn } from "@mealhrs/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { CustomerContextProvider } from "@/lib/customer-context";
import { CustomerActivityProvider } from "@/lib/customer-activity-context";

const socialActions = vi.hoisted(() => ({ getSocialStateAction: vi.fn(), setPostSavedAction: vi.fn(), setVendorFollowedAction: vi.fn() }));
vi.mock("@/features/saved/actions", () => socialActions);
const postActions = vi.hoisted(() => ({ getPostSocialAction: vi.fn(), setPostLikedAction: vi.fn(), addPostCommentAction: vi.fn(), deletePostCommentAction: vi.fn(), setCommentReactionAction: vi.fn() }));
vi.mock("./post-social-actions", () => postActions);
import { ReelsFeed, type ReelFeeds } from "./reels-feed";
import { useCartStore } from "@/features/cart/cart-store";

beforeAll(()=>{class Observer{observe(){} disconnect(){}};vi.stubGlobal("IntersectionObserver",Observer);});
const item={id:"post",vendor:{id:asVendorId("vendor-amaka"),name:"Amaka's Kitchen",handle:"@Amaka",slug:"amakas-kitchen",publicArea:"Ikotun",verified:true},caption:"Fresh food",media:{kind:"image" as const,src:"/assets/hero-jollof.png",width:960,height:1280,alt:"Jollof"},engagement:{likes:2,comments:1,saves:0},meal:{dishId:asDishId("dish"),offerId:asOfferId("offer"),name:"Jollof",imageUrl:"/assets/hero-jollof.png",price:ngn(3500),offerStatus:"available" as const}};
const feeds:ReelFeeds={"area-ikotun":{near_me:[item],following:[item],explore_nigeria:[item]},"area-egbe":{near_me:[item],following:[item],explore_nigeria:[item]},"area-ikeja":{near_me:[],following:[item],explore_nigeria:[item]}};
describe("ReelsFeed",()=>{it("toggles Follow state",()=>{render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"},{id:asAreaId("area-egbe"),name:"Egbe",state:"Lagos"},{id:asAreaId("area-ikeja"),name:"Ikeja",state:"Lagos"}]}><CustomerActivityProvider initialFollowedVendorIds={[]} initialSavedPostIds={[]}><ReelsFeed feeds={feeds}/></CustomerActivityProvider></CustomerContextProvider>);const follow=screen.getByRole("button",{name:"Follow"});fireEvent.click(follow);expect(screen.getAllByRole("button",{name:"Following"}).find(button=>button.getAttribute("aria-pressed")==="true")).toBeDefined();});});
describe("Reels feed resilience",()=>{it("uses zero engagement for an incomplete API post",()=>{const incompleteItem={...item,engagement:undefined} as unknown as typeof item;const incompleteFeeds:ReelFeeds={"area-ikotun":{near_me:[incompleteItem],following:[incompleteItem],explore_nigeria:[incompleteItem]}};render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={incompleteFeeds}/></CustomerContextProvider>);expect(screen.getAllByText("0").length).toBeGreaterThan(0);});});
describe("Reels engagement",()=>{it("opens local comments, likes on double tap, and reacts to comments",()=>{render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><CustomerActivityProvider initialFollowedVendorIds={[]} initialSavedPostIds={[]}><ReelsFeed feeds={feeds}/></CustomerActivityProvider></CustomerContextProvider>);fireEvent.doubleClick(document.querySelector("article")!);expect(screen.getByRole("button",{name:"Like"})).toHaveAttribute("aria-pressed","true");fireEvent.click(screen.getByRole("button",{name:"Comments"}));expect(screen.getByRole("heading",{name:"Join the conversation"})).toBeInTheDocument();fireEvent.change(screen.getByLabelText("Add a comment"),{target:{value:"Looks delicious"}});fireEvent.click(screen.getByRole("button",{name:"Post"}));expect(screen.getByText("Looks delicious")).toBeInTheDocument();const love=screen.getByRole("button",{name:"Love comment"});fireEvent.click(love);expect(love).toHaveAttribute("aria-pressed","true");expect(love).toHaveTextContent("1");});});
describe("Reels sharing",()=>{it("opens the share sheet with local contacts and actions",()=>{render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><CustomerActivityProvider initialFollowedVendorIds={[]} initialSavedPostIds={[]}><ReelsFeed feeds={feeds}/></CustomerActivityProvider></CustomerContextProvider>);fireEvent.click(screen.getByRole("button",{name:"Share"}));expect(screen.getByRole("heading",{name:"Send this food story"})).toBeInTheDocument();expect(screen.getByRole("button",{name:/Amara/})).toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Repost"}));expect(screen.getByRole("status")).toHaveTextContent("Reposted in this frontend preview");});});
describe("Reels cart action",()=>{it("adds an immediate meal from the quick-order sheet",()=>{useCartStore.getState().clear();render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><CustomerActivityProvider initialFollowedVendorIds={[]} initialSavedPostIds={[]}><ReelsFeed feeds={feeds}/></CustomerActivityProvider></CustomerContextProvider>);fireEvent.click(screen.getByRole("button",{name:/Jollof/}));fireEvent.click(screen.getByRole("button",{name:"Add to order"}));expect(useCartStore.getState().cart?.items[0]?.offerId).toBe(asOfferId("offer"));});});
describe("Reels carousel",()=>{it("changes slides with dots and focused arrow keys",()=>{const carouselItem={...item,id:"carousel-post",media:{kind:"carousel" as const,items:[{kind:"image" as const,src:"/assets/hero-jollof.png",width:960,height:1280,alt:"First plate"},{kind:"image" as const,src:"/assets/hero-egusi.png",width:960,height:1280,alt:"Second plate"},{kind:"image" as const,src:"/assets/hero-jollof.png",width:960,height:1280,alt:"Third plate"}]}};const carouselFeeds:ReelFeeds={"area-ikotun":{near_me:[carouselItem],following:[carouselItem],explore_nigeria:[carouselItem]}};render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={carouselFeeds}/></CustomerContextProvider>);const region=screen.getByRole("group",{name:/Photo carousel, slide 1 of 3/});fireEvent.click(screen.getByRole("button",{name:"Show photo 2 of 3"}));expect(screen.getByRole("group",{name:/slide 2 of 3/})).toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Show photo 3 of 3"}));expect(screen.getByRole("group",{name:/slide 3 of 3/})).toBeInTheDocument();region.focus();fireEvent.keyDown(region,{key:"ArrowLeft"});expect(screen.getByRole("group",{name:/slide 2 of 3/})).toBeInTheDocument();});});
describe("Reels carousel swipe",()=>{it("changes slides on a horizontal swipe",()=>{const carouselItem={...item,id:"swipe-carousel",media:{kind:"carousel" as const,items:[{kind:"image" as const,src:"/assets/hero-jollof.png",width:960,height:1280,alt:"First plate"},{kind:"image" as const,src:"/assets/egusi-pounded-yam.png",width:960,height:1280,alt:"Second plate"}]}};const carouselFeeds:ReelFeeds={"area-ikotun":{near_me:[carouselItem],following:[carouselItem],explore_nigeria:[carouselItem]}};render(<CustomerContextProvider initialAreas={[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}]}><ReelsFeed feeds={carouselFeeds}/></CustomerContextProvider>);const region=screen.getByRole("group",{name:/Photo carousel, slide 1 of 2/});fireEvent.pointerDown(region,{clientX:220,clientY:120});fireEvent.pointerUp(region,{clientX:120,clientY:122});expect(screen.getByRole("group",{name:/Photo carousel, slide 2 of 2/})).toBeInTheDocument();});});

const areas=[{id:asAreaId("area-ikotun"),name:"Ikotun",state:"Lagos"}];
describe("ReelsFeed with the HTTP API",()=>{
  it("loads follows from the API and keeps Follow when the API refuses",async()=>{
    socialActions.getSocialStateAction.mockResolvedValue({ok:true,data:{savedPostIds:["post"],followedVendorIds:[]}});
    socialActions.setVendorFollowedAction.mockResolvedValue({ok:false,message:"Sign in to save posts and follow kitchens."});
    render(<CustomerContextProvider initialAreas={areas}><CustomerActivityProvider live><ReelsFeed feeds={feeds}/></CustomerActivityProvider></CustomerContextProvider>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"Save"})).toHaveAttribute("aria-pressed","true"));
    fireEvent.click(screen.getByRole("button",{name:"Follow"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in to save posts and follow kitchens.");
    expect(socialActions.setVendorFollowedAction).toHaveBeenCalledWith("vendor-amaka",true);
    expect(screen.getByRole("button",{name:"Follow"})).toHaveAttribute("aria-pressed","false");
  });
  it("shows Following only after the API confirms",async()=>{
    socialActions.getSocialStateAction.mockResolvedValue({ok:true,data:{savedPostIds:[],followedVendorIds:[]}});
    socialActions.setVendorFollowedAction.mockResolvedValue({ok:true,data:null});
    render(<CustomerContextProvider initialAreas={areas}><CustomerActivityProvider live><ReelsFeed feeds={feeds}/></CustomerActivityProvider></CustomerContextProvider>);
    fireEvent.click(await screen.findByRole("button",{name:"Follow"}));
    await waitFor(()=>expect(screen.getAllByRole("button",{name:"Following"}).some(button=>button.getAttribute("aria-pressed")==="true")).toBe(true));
  });
});

describe("Reels likes and comments with the HTTP API",()=>{
  const state=(patch:Partial<{likes:number;liked:boolean;commentsCount:number;comments:unknown[]}>={})=>({ok:true,data:{likes:2,liked:false,commentsCount:0,comments:[],...patch}});
  const comment={id:"c1",author:"Teni A.",body:"Looks delicious",createdAt:"2026-12-20T10:00:00.000Z",likes:0,loves:1,viewerReaction:"love",mine:true};
  const renderLive=()=>render(<CustomerContextProvider initialAreas={areas}><ReelsFeed feeds={feeds} live/></CustomerContextProvider>);
  it("shows the server like state and keeps it when the API refuses",async()=>{
    postActions.getPostSocialAction.mockResolvedValue(state({likes:7,liked:false}));
    postActions.setPostLikedAction.mockResolvedValueOnce({ok:false,message:"Sign in to like and comment on food stories."}).mockResolvedValueOnce(state({likes:8,liked:true}));
    renderLive();
    expect(await screen.findByText("7")).toBeInTheDocument();
    const like=screen.getByRole("button",{name:"Like"});
    fireEvent.click(like);
    expect(await screen.findByText("Sign in to like and comment on food stories.")).toBeInTheDocument();
    expect(like).toHaveAttribute("aria-pressed","false");
    fireEvent.click(like);
    await waitFor(()=>expect(like).toHaveAttribute("aria-pressed","true"));
    expect(screen.getByText("8")).toBeInTheDocument();
    expect(postActions.setPostLikedAction).toHaveBeenLastCalledWith("post",true);
  });
  it("posts, reacts to and deletes comments through the API",async()=>{
    postActions.getPostSocialAction.mockResolvedValue(state());
    postActions.addPostCommentAction.mockResolvedValue(state({commentsCount:1,comments:[comment]}));
    postActions.setCommentReactionAction.mockResolvedValue(state({commentsCount:1,comments:[{...comment,loves:0,viewerReaction:null}]}));
    postActions.deletePostCommentAction.mockResolvedValue(state());
    renderLive();
    fireEvent.click(screen.getByRole("button",{name:"Comments"}));
    expect(await screen.findByText("No comments yet. Be the first to respond.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Add a comment"),{target:{value:"Looks delicious"}});
    fireEvent.click(screen.getByRole("button",{name:"Post"}));
    expect(await screen.findByText("Looks delicious")).toBeInTheDocument();
    expect(postActions.addPostCommentAction).toHaveBeenCalledWith("post","Looks delicious");
    fireEvent.click(screen.getByRole("button",{name:"Love comment"}));
    await waitFor(()=>expect(postActions.setCommentReactionAction).toHaveBeenCalledWith("post","c1",null));
    fireEvent.click(screen.getByRole("button",{name:"Delete your comment: Looks delicious"}));
    await waitFor(()=>expect(screen.queryByText("Looks delicious")).not.toBeInTheDocument());
    expect(postActions.deletePostCommentAction).toHaveBeenCalledWith("post","c1");
  });
});
