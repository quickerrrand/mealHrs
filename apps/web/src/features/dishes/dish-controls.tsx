"use client";

import type { DeliveryEligibility, Dish, MenuOffer, Vendor } from "@mealhrs/domain";
import { formatMoney } from "@mealhrs/domain";
import { Bookmark, Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import styles from "../discovery/discovery.module.css";
import { useAddToCart } from "@/features/cart/use-add-to-cart";
import { isCutoffPassed } from "@/features/meal-drops/effective-availability";
import { getCutoffCountdown } from "@/features/meal-drops/cutoff-countdown";
import { useCustomerActivity } from "@/lib/customer-activity-context";
import { formatRating } from "@/lib/format-or-na";

export function DishControls({ areaName = "your area", dish, eligibility, now, offer, vendor }: Readonly<{ areaName?: string; dish: Dish; eligibility: DeliveryEligibility; now?: string; offer: MenuOffer; vendor: Vendor }>) {
  const { isMealSaved, toggleSaveMeal } = useCustomerActivity();
  const { add, ui: addToCartUi } = useAddToCart();
  // Availability comes only from the public catalog; the server quote re-checks it at checkout (C-2).
  const currentDish = dish;
  const currentOffer = offer;
  const saved = isMealSaved(currentDish.id) || isMealSaved(currentOffer.id);
  const [quantity,setQuantity] = useState(1);
  const [instructions,setInstructions] = useState("");
  const [selections,setSelections] = useState<Record<string,readonly string[]>>(() => Object.fromEntries(dish.optionGroups.map(group => [group.id, group.required && group.choices[0] ? [group.choices[0].id] : []])));
  const cutoffCountdown = currentOffer.availability.status === "preorder" && Boolean(now)
    ? getCutoffCountdown(currentOffer.availability.cutoffAt, now)
    : null;
  const cutoffPassed = currentOffer.availability.status === "preorder" && Boolean(now) && isCutoffPassed(currentOffer.availability.cutoffAt, now!);
  const unavailable = cutoffPassed || currentOffer.availability.status === "unavailable" || eligibility.status === "outside_area" || eligibility.status === "delivery_paused" || (eligibility.status === "pickup_only" && !currentOffer.availableFulfillment.includes("pickup"));
  const total = currentOffer.price.amount + currentDish.optionGroups.flatMap((group) => group.choices).filter((choice) => Object.values(selections).flat().includes(choice.id)).reduce((sum, choice) => sum + choice.priceDelta.amount, 0);
  const timing = currentOffer.availability.status === "available_now" ? currentOffer.availability.preparationEstimate : currentOffer.availability.status === "preorder" ? currentOffer.availability.fulfillmentWindow : currentOffer.availability.reason;
  const eligibilityText = eligibility.status === "eligible" ? `Delivers to ${areaName} · ${eligibility.estimate}` : eligibility.status === "pickup_only" ? `${eligibility.reason} ${eligibility.pickupWindow}` : eligibility.reason;
  const toggle = (groupId:string,choiceId:string,multiple:boolean) => setSelections(current => ({...current,[groupId]:multiple ? (current[groupId]?.includes(choiceId) ? current[groupId]?.filter(id=>id!==choiceId) ?? [] : [...(current[groupId]??[]),choiceId]) : [choiceId]}));
  return <div className={`${styles.detailPanel} ${styles.stack}`}>
    <div><Status tone={currentOffer.availability.status === "preorder" && !cutoffPassed ? "warning" : unavailable ? "neutral" : "success"}>{cutoffPassed ? "Cutoff passed" : currentOffer.availability.status === "available_now" ? "Available now" : currentOffer.availability.status === "preorder" ? "Pre-order" : "Unavailable"}</Status><h1>{currentDish.name}</h1><p className={styles.small}><Link href={`/k/${vendor.slug}`}>{vendor.name}</Link> · {vendor.rating === null ? "No ratings yet" : `${formatRating(vendor.rating)} rating`}</p><p>{currentDish.description}</p></div>
    {cutoffCountdown && !cutoffPassed ? (
      <div className={`${styles.dropBanner} ${cutoffCountdown.isUrgent ? styles.dropBannerUrgent : ""}`} role="status">
        <strong>Order cutoff:</strong> {cutoffCountdown.cutoffDateFormatted}
        <br />
        <span>⏳ {cutoffCountdown.isUrgent ? "Closing soon: " : "Closes in: "}<strong>{cutoffCountdown.formattedCountdown}</strong> · Fulfillment: {timing}</span>
      </div>
    ) : null}
    <div className={styles.detailFacts}><div className={styles.fact}><small>{currentOffer.orderingMode === "immediate" ? "Preparation" : "Fulfillment"}</small><strong>{timing}</strong></div><div className={styles.fact}><small>{eligibility.status === "pickup_only" ? "Pickup" : "Delivery"}</small><strong>{eligibility.status === "eligible" ? formatMoney(eligibility.deliveryFee) : eligibility.status === "pickup_only" ? "Pickup only" : "Unavailable"}</strong></div><div className={styles.fact}><small>Ordering</small><strong>{currentOffer.orderingMode === "immediate" ? "Order now" : "Pre-order"}</strong></div></div>
    <div className={`${styles.notice} ${unavailable ? styles.noticeWarning : ""}`} role="status">{eligibilityText}</div>
    {currentDish.optionGroups.map(group=><fieldset className={styles.stack} style={{border:0,padding:0}} key={group.id} disabled={unavailable}><legend className={styles.small}>{group.name} · {group.required ? "Required" : "Optional"}</legend>{group.choices.map(choice=><label className={styles.choice} key={choice.id}><input type={group.selection === "single" ? "radio" : "checkbox"} name={`dish-${group.id}`} checked={selections[group.id]?.includes(choice.id) ?? false} disabled={!choice.available} onChange={()=>toggle(group.id,choice.id,group.selection === "multiple")}/><span><strong>{choice.name}</strong><small>{choice.priceDelta.amount ? `+ ${formatMoney(choice.priceDelta)}` : "Included"}{!choice.available ? " · Unavailable" : ""}</small></span></label>)}</fieldset>)}
    <p className={styles.small}><strong>Allergens:</strong> {currentDish.allergens.length ? currentDish.allergens.join(", ") : "Not declared by the kitchen. Ask the kitchen before ordering if you have an allergy."}</p>
    <label className={styles.field}><span>Special instructions</span><textarea className={styles.textarea} maxLength={300} placeholder="Optional note for the kitchen" value={instructions} onChange={event=>setInstructions(event.target.value)}/></label>
    <div className={styles.split}><div><small className={styles.muted}>Total</small><div className={styles.price}>{formatMoney({...currentOffer.price,amount:total*quantity})}</div></div><div className={styles.quantity}><button type="button" onClick={()=>setQuantity(Math.max(1,quantity-1))} aria-label="Decrease quantity"><Minus/></button><output>{quantity}</output><button type="button" onClick={()=>setQuantity(quantity+1)} aria-label="Increase quantity"><Plus/></button></div></div>
    <Button block disabled={unavailable} onClick={()=>{if(unavailable)return;const chosen=currentDish.optionGroups.flatMap(group=>group.choices.filter(choice=>selections[group.id]?.includes(choice.id)).map(choice=>({group,choice})));add({vendorId:vendor.id,orderingMode:currentOffer.orderingMode,...(currentOffer.mealDropId?{mealDropId:currentOffer.mealDropId}:{})},{id:`${currentOffer.id}:${JSON.stringify(selections)}`,dishId:currentDish.id,offerId:currentOffer.id,name:currentDish.name,imageUrl:currentDish.imageUrl,unitPrice:currentOffer.price,quantity,selectedOptions:chosen.map(({group,choice})=>({name:group.name,value:choice.name,priceDelta:choice.priceDelta})),optionIds:chosen.map(({choice})=>choice.id),...(instructions.trim()?{instructions:instructions.trim()}:{})});}}>{unavailable ? "Currently unavailable" : currentOffer.orderingMode === "meal_drop" ? "Add pre-order" : "Add to order"}</Button>
    <Button type="button" variant="secondary" block onClick={()=>toggleSaveMeal(currentDish.id)} aria-pressed={saved}><Bookmark size={16} fill={saved ? "currentColor" : "none"} aria-hidden="true" style={{marginRight:6}}/>{saved ? "Saved in your collection ✓" : "Save meal to collection"}</Button>
    {addToCartUi}
  </div>;
}
