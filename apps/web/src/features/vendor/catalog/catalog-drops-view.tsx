"use client";

import type { MealDropCreateInput, MealDropPatchInput, VendorDish, VendorMealDrop } from "@mealhrs/contracts";
import { useState, type FormEvent } from "react";
import { ActionNotice, type ActionFailure, type ActionResult } from "@/components/action-feedback";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Status } from "@/components/ui/status";
import { AdminDialog } from "@/features/admin/admin-dialog";
import { fromLocalInput, toLocalInput } from "./catalog-format";

type DropUpdate = (mealDropId: string, input: MealDropPatchInput) => Promise<ActionResult<Readonly<{ mealDrop: VendorMealDrop; refundedOrders: number }>>>;

export type DropActions = Readonly<{
  onCreate: (input: MealDropCreateInput) => Promise<ActionResult<VendorMealDrop>>;
  onUpdate: DropUpdate;
}>;

const STATUS_LABEL: Record<VendorMealDrop["status"], string> = {
  scheduled: "Scheduled",
  open: "Open for pre-orders",
  locked: "Locked",
  completed: "Completed",
  cancelled: "Cancelled",
};

const isActive = (drop: VendorMealDrop) => drop.status === "scheduled" || drop.status === "open";

/** Meal Drops on the vendor catalog API (HTTP mode). Cancelling refunds every paid pre-order of the drop. */
export function CatalogDropsView({ mealDrops, dishes, onCreate, onUpdate }: Readonly<{ mealDrops: readonly VendorMealDrop[]; dishes: readonly VendorDish[] }> & DropActions) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<VendorMealDrop | null>(null);
  const [cancelling, setCancelling] = useState<VendorMealDrop | null>(null);
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState(false);
  const dishName = (id: string) => dishes.find((dish) => dish.id === id)?.name ?? "Archived dish";

  const cancel = async () => {
    if (!cancelling) return;
    setPending(true);
    const result = await onUpdate(cancelling.id, { status: "cancelled" });
    setPending(false);
    if (result.ok) {
      const count = result.data.refundedOrders;
      setFailure(null);
      setFeedback(`${cancelling.title} was cancelled. Refunds were started for ${count} paid ${count === 1 ? "order" : "orders"}.`);
      setCancelling(null);
    } else {
      setFailure(result);
    }
  };

  return (
    <div className="vendor-page">
      <header className="vendor-page-head">
        <div>
          <p className="vendor-eyebrow">Meal Drops</p>
          <h1>Pre-order batches</h1>
          <p>Scheduled batches customers pre-order before a cutoff. Changes are saved to MealHrs.</p>
        </div>
        <Button size="sm" onClick={() => setCreating(true)} disabled={dishes.length === 0}>Create Meal Drop</Button>
      </header>

      {feedback ? <Notice tone="success">{feedback}</Notice> : null}
      {!cancelling ? <ActionNotice failure={failure} /> : null}

      {mealDrops.length === 0 ? (
        <EmptyState title="No Meal Drops yet" description={dishes.length ? "Create a batch from one of your dishes." : "Add a dish to your menu first."} />
      ) : (
        <section className="card card--pad stack" aria-label="Meal Drops">
          {mealDrops.map((drop) => (
            <article key={drop.id} className="cluster" style={{ justifyContent: "space-between", borderBottom: "1px solid var(--color-line)", paddingBottom: 12 }}>
              <div>
                <Status tone={drop.status === "cancelled" ? "danger" : isActive(drop) ? "success" : "neutral"}>{STATUS_LABEL[drop.status]}</Status>
                <strong style={{ display: "block", marginTop: 4 }}>{drop.title}</strong>
                <small className="vendor-muted">
                  {dishName(drop.dishId)} · batch {drop.batchDate} · cutoff {drop.cutoffAt ? new Date(drop.cutoffAt).toLocaleString("en-NG") : "not set"} ·{" "}
                  {drop.portionsReserved} of {drop.portionsMax} portions reserved · up to {drop.maxPerOrder} per order
                </small>
              </div>
              {isActive(drop) ? (
                <div className="cluster" style={{ gap: 6 }}>
                  <Button size="sm" variant="secondary" onClick={() => setEditing(drop)} aria-label={`Edit ${drop.title}`}>Edit</Button>
                  <Button size="sm" variant="danger" onClick={() => setCancelling(drop)} aria-label={`Cancel ${drop.title}`}>Cancel drop</Button>
                </div>
              ) : null}
            </article>
          ))}
        </section>
      )}

      {creating ? (
        <CreateDropDialog
          dishes={dishes}
          onClose={() => setCreating(false)}
          onCreate={onCreate}
          onSaved={(drop) => {
            setFailure(null);
            setFeedback(`${drop.title} was created.`);
            setCreating(false);
          }}
        />
      ) : null}

      {editing ? (
        <EditDropDialog
          drop={editing}
          onClose={() => setEditing(null)}
          onUpdate={onUpdate}
          onSaved={(drop) => {
            setFailure(null);
            setFeedback(`${drop.title} was updated.`);
            setEditing(null);
          }}
        />
      ) : null}

      <AdminDialog
        open={cancelling !== null}
        title={cancelling ? `Cancel ${cancelling.title}?` : "Cancel Meal Drop"}
        description="Every customer who has paid for this Meal Drop will be refunded in full, and no new pre-orders can be placed. This cannot be undone."
        onClose={() => setCancelling(null)}
      >
        <div className="stack" style={{ gap: 12 }}>
          {cancelling ? (
            <p style={{ margin: 0, fontSize: "0.74rem" }}>
              {cancelling.portionsReserved} {cancelling.portionsReserved === 1 ? "portion is" : "portions are"} reserved on this drop.
            </p>
          ) : null}
          <ActionNotice failure={cancelling ? failure : null} />
          <div className="cluster" style={{ justifyContent: "flex-end" }}>
            <Button variant="secondary" onClick={() => setCancelling(null)}>Keep drop</Button>
            <Button variant="danger" disabled={pending} onClick={cancel}>{pending ? "Cancelling…" : "Cancel drop and refund customers"}</Button>
          </div>
        </div>
      </AdminDialog>
    </div>
  );
}

function CreateDropDialog({
  dishes,
  onClose,
  onCreate,
  onSaved,
}: Readonly<{ dishes: readonly VendorDish[]; onClose: () => void; onSaved: (drop: VendorMealDrop) => void } & Pick<DropActions, "onCreate">>) {
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    setPending(true);
    const result = await onCreate({
      dishId: text("dishId"),
      title: text("title"),
      batchDate: text("batchDate"),
      cutoffAt: fromLocalInput(text("cutoffAt")),
      portionsMax: Number(text("portionsMax")),
      maxPerOrder: Number(text("maxPerOrder")),
    });
    setPending(false);
    if (result.ok) onSaved(result.data);
    else setFailure(result);
  };

  return (
    <AdminDialog open title="Create Meal Drop" description="Customers can pre-order until the cutoff." onClose={onClose}>
      <form className="stack" style={{ gap: 12 }} onSubmit={submit} noValidate>
        <label className="vendor-step-field">
          <span>Dish</span>
          <select name="dishId" defaultValue={dishes[0]?.id}>
            {dishes.map((dish) => (
              <option key={dish.id} value={dish.id}>{dish.name}</option>
            ))}
          </select>
        </label>
        <label className="vendor-step-field">
          <span>Drop name</span>
          <input name="title" required minLength={3} maxLength={120} />
        </label>
        <label className="vendor-step-field">
          <span>Batch date</span>
          <input name="batchDate" type="date" required />
        </label>
        <label className="vendor-step-field">
          <span>Pre-order cutoff</span>
          <input name="cutoffAt" type="datetime-local" required />
        </label>
        <label className="vendor-step-field">
          <span>Portions available</span>
          <input name="portionsMax" type="number" min={1} required />
        </label>
        <label className="vendor-step-field">
          <span>Most portions per order</span>
          <input name="maxPerOrder" type="number" min={1} defaultValue={4} required />
        </label>
        <ActionNotice failure={failure} />
        <div className="cluster" style={{ justifyContent: "flex-end" }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create Meal Drop"}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

function EditDropDialog({
  drop,
  onClose,
  onSaved,
  onUpdate,
}: Readonly<{ drop: VendorMealDrop; onClose: () => void; onSaved: (drop: VendorMealDrop) => void; onUpdate: DropUpdate }>) {
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const cutoff = String(form.get("cutoffAt") ?? "");
    setPending(true);
    const result = await onUpdate(drop.id, {
      portionsMax: Number(form.get("portionsMax")),
      ...(cutoff !== toLocalInput(drop.cutoffAt) ? { cutoffAt: fromLocalInput(cutoff) } : {}),
    });
    setPending(false);
    if (result.ok) onSaved(result.data.mealDrop);
    else setFailure(result);
  };

  return (
    <AdminDialog open title={`Edit ${drop.title}`} description={`${drop.portionsReserved} portions are already reserved.`} onClose={onClose}>
      <form className="stack" style={{ gap: 12 }} onSubmit={submit} noValidate>
        <label className="vendor-step-field">
          <span>Portions available</span>
          <input name="portionsMax" type="number" min={Math.max(1, drop.portionsReserved)} defaultValue={drop.portionsMax} required />
        </label>
        <label className="vendor-step-field">
          <span>Pre-order cutoff</span>
          <input name="cutoffAt" type="datetime-local" defaultValue={toLocalInput(drop.cutoffAt)} />
        </label>
        <ActionNotice failure={failure} />
        <div className="cluster" style={{ justifyContent: "flex-end" }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
