"use client";

import type { VendorDish, VendorDishInput, VendorDishPatch } from "@mealhrs/contracts";
import type { DishOptionGroup } from "@mealhrs/domain";
import { useState, type FormEvent } from "react";
import { ActionNotice, type ActionFailure, type ActionResult } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { AdminDialog } from "@/features/admin/admin-dialog";
import { nairaToKobo } from "@/features/admin/admin-format";
import { DishOptionsEditor } from "../operations/dish-options-editor";
import { koboLabel, toEditorGroups, toInputGroups } from "./catalog-format";

export type MenuActions = Readonly<{
  onCreate: (input: VendorDishInput) => Promise<ActionResult<VendorDish>>;
  onUpdate: (dishId: string, input: VendorDishPatch) => Promise<ActionResult<VendorDish>>;
  onArchive: (dishId: string) => Promise<ActionResult<null>>;
}>;

/** Menu on the vendor catalog API (HTTP mode). Every change is saved by the API; the page re-reads after success. */
export function CatalogMenuView({ dishes, onCreate, onUpdate, onArchive }: Readonly<{ dishes: readonly VendorDish[] }> & MenuActions) {
  const [editing, setEditing] = useState<VendorDish | "new" | null>(null);
  const [archiving, setArchiving] = useState<VendorDish | null>(null);
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState(false);

  const toggle = async (dish: VendorDish) => {
    setPending(true);
    const result = await onUpdate(dish.id, { isAvailable: !dish.isAvailable });
    setPending(false);
    setFailure(result.ok ? null : result);
    if (result.ok) setFeedback(`${dish.name} is now ${result.data.isAvailable ? "available" : "paused"}.`);
  };

  const archive = async () => {
    if (!archiving) return;
    setPending(true);
    const result = await onArchive(archiving.id);
    setPending(false);
    setFailure(result.ok ? null : result);
    if (result.ok) setFeedback(`${archiving.name} was archived and removed from your menu.`);
    setArchiving(null);
  };

  return (
    <div className="vendor-page">
      <header className="vendor-page-head">
        <div>
          <p className="vendor-eyebrow">Menu</p>
          <h1>Dishes</h1>
          <p>Dishes customers can order now or pre-order through a Meal Drop. Changes are saved to MealHrs.</p>
        </div>
        <Button size="sm" onClick={() => setEditing("new")}>Add dish</Button>
      </header>

      {feedback ? <Notice tone="success">{feedback}</Notice> : null}
      <ActionNotice failure={failure} />

      {dishes.length === 0 ? (
        <EmptyState title="No dishes yet" description="Add your first dish to start taking orders." />
      ) : (
        <section className="card card--pad stack" aria-label="Menu dishes">
          {dishes.map((dish) => (
            <article key={dish.id} className="cluster" style={{ justifyContent: "space-between", borderBottom: "1px solid var(--color-line)", paddingBottom: 12 }}>
              <div>
                <div className="cluster" style={{ gap: 6 }}>
                  <Status tone={dish.isAvailable ? "success" : "neutral"}>{dish.isAvailable ? "Available" : "Paused"}</Status>
                  {dish.restricted ? <Status tone="warning">Restricted — not orderable</Status> : null}
                  <small className="vendor-muted">{dish.category}</small>
                </div>
                <strong style={{ display: "block", marginTop: 4 }}>{dish.name}</strong>
                <small className="vendor-muted">
                  {koboLabel(dish.priceKobo)} · {dish.allergens === null ? "Allergens not declared" : dish.allergens.length ? dish.allergens.join(", ") : "No allergens"}
                </small>
              </div>
              <div className="cluster" style={{ gap: 6 }}>
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => toggle(dish)} aria-label={`${dish.isAvailable ? "Pause" : "Resume"} ${dish.name}`}>
                  {dish.isAvailable ? "Pause" : "Resume"}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEditing(dish)} aria-label={`Edit ${dish.name}`}>Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => setArchiving(dish)} aria-label={`Archive ${dish.name}`}>Archive</Button>
              </div>
            </article>
          ))}
        </section>
      )}

      {editing ? (
        <DishFormDialog
          dish={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSubmit={(input) => (editing === "new" ? onCreate(input) : onUpdate(editing.id, input))}
          onSaved={(dish) => {
            setFailure(null);
            setFeedback(`${dish.name} was saved.`);
            setEditing(null);
          }}
        />
      ) : null}

      <AdminDialog
        open={archiving !== null}
        title={archiving ? `Archive ${archiving.name}?` : "Archive dish"}
        description="Customers will no longer see this dish. Orders already placed are not affected."
        onClose={() => setArchiving(null)}
      >
        <div className="cluster" style={{ justifyContent: "flex-end" }}>
          <Button variant="secondary" onClick={() => setArchiving(null)}>Keep dish</Button>
          <Button variant="danger" disabled={pending} onClick={archive}>Archive dish</Button>
        </div>
      </AdminDialog>
    </div>
  );
}

function DishFormDialog({
  dish,
  onClose,
  onSaved,
  onSubmit,
}: Readonly<{
  dish: VendorDish | null;
  onClose: () => void;
  onSaved: (dish: VendorDish) => void;
  onSubmit: (input: VendorDishInput) => Promise<ActionResult<VendorDish>>;
}>) {
  const [groups, setGroups] = useState<DishOptionGroup[]>(() => toEditorGroups(dish?.optionGroups ?? []));
  const [undeclared, setUndeclared] = useState(dish ? dish.allergens === null : true);
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    const naira = Number(text("price"));
    if (!Number.isFinite(naira) || naira <= 0) {
      setFailure({ ok: false, message: "Enter a price above ₦0." });
      return;
    }
    const input: VendorDishInput = {
      name: text("name"),
      category: text("category"),
      description: text("description"),
      priceKobo: nairaToKobo(naira),
      imageUrl: text("imageUrl"),
      allergens: undeclared ? null : text("allergens").split(",").map((item) => item.trim()).filter(Boolean),
      optionGroups: toInputGroups(groups),
      isAvailable: form.get("isAvailable") === "on",
    };
    setPending(true);
    const result = await onSubmit(input);
    setPending(false);
    if (result.ok) onSaved(result.data);
    else setFailure(result);
  };

  return (
    <AdminDialog open title={dish ? `Edit ${dish.name}` : "Add dish"} description="Saved to your MealHrs menu." onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate style={{ gap: 12, maxHeight: "70vh", overflowY: "auto" }}>
        <label className="vendor-step-field">
          <span>Dish name</span>
          <input name="name" required minLength={2} maxLength={120} defaultValue={dish?.name ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Category</span>
          <input name="category" required minLength={2} maxLength={60} defaultValue={dish?.category ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Description</span>
          <textarea name="description" rows={2} maxLength={1000} defaultValue={dish?.description ?? ""} />
        </label>
        <label className="vendor-step-field">
          <span>Price (₦)</span>
          <input name="price" inputMode="decimal" required defaultValue={dish ? String(dish.priceKobo / 100) : ""} />
        </label>
        <label className="vendor-step-field">
          <span>Photo URL (https, approved image host)</span>
          <input name="imageUrl" type="url" required defaultValue={dish?.imageUrl ?? ""} />
        </label>
        <label className="cluster" style={{ gap: 8, fontSize: "0.72rem" }}>
          <input type="checkbox" checked={undeclared} onChange={(event) => setUndeclared(event.target.checked)} />
          Allergens not declared
        </label>
        {!undeclared ? (
          <label className="vendor-step-field">
            <span>Allergens (comma separated; leave empty for none)</span>
            <input name="allergens" defaultValue={dish?.allergens?.join(", ") ?? ""} />
          </label>
        ) : null}
        <label className="cluster" style={{ gap: 8, fontSize: "0.72rem" }}>
          <input type="checkbox" name="isAvailable" defaultChecked={dish?.isAvailable ?? true} />
          Available to order
        </label>
        <DishOptionsEditor groups={groups} onChange={setGroups} />
        <ActionNotice failure={failure} />
        <div className="cluster" style={{ justifyContent: "flex-end" }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save dish"}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
