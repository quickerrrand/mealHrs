import type { VendorDish, VendorDishInput } from "@mealhrs/contracts";
import { formatMoney, ngn, type DishOptionGroup } from "@mealhrs/domain";

export const koboLabel = (kobo: number) => formatMoney(ngn(kobo / 100));

/** "2026-11-08T17:00:00.000Z" → value for <input type="datetime-local"> in the browser's zone. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** datetime-local value → ISO instant, or "" when empty/invalid (the server rejects it with a message). */
export const fromLocalInput = (value: string) => {
  const time = Date.parse(value);
  return Number.isNaN(time) ? "" : new Date(time).toISOString();
};

/**
 * API option groups → the shared DishOptionsEditor shape. The editor shows three preset slots (protein = pick one
 * required, extras = pick many, portions = pick one optional); any further group keeps its id and is saved unchanged.
 * shortcut: multi-select groups save maxSelect = option count; add a max-select field when kitchens need tighter limits.
 */
export function toEditorGroups(groups: VendorDish["optionGroups"]): DishOptionGroup[] {
  const used = new Set<string>();
  return groups.map((group) => {
    const preset = group.maxSelect > 1 ? "extras" : group.required ? "protein" : "portions";
    const id = used.has(preset) ? group.id : preset;
    used.add(id);
    return {
      id,
      name: group.name,
      required: group.required,
      selection: group.maxSelect > 1 ? "multiple" : "single",
      choices: group.options.map((option) => ({ id: option.id, name: option.name, priceDelta: ngn(option.priceDeltaKobo / 100), available: true })),
    };
  });
}

export function toInputGroups(groups: readonly DishOptionGroup[]): VendorDishInput["optionGroups"] {
  return groups
    .map((group) => ({
      name: group.name,
      required: group.required,
      maxSelect: group.selection === "single" ? 1 : Math.max(1, group.choices.filter((c) => c.name.trim()).length),
      options: group.choices
        .filter((choice) => choice.name.trim())
        .map((choice) => ({ name: choice.name.trim(), priceDeltaKobo: Math.round(choice.priceDelta.amount * 100) })),
    }))
    .filter((group) => group.options.length > 0);
}
