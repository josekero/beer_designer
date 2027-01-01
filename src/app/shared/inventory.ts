import {
  BrewDay,
  IngredientCatalogType,
  InventoryLot,
  InventoryUnit,
  Recipe,
} from '../models/brewing.models';

export interface StockedIngredient {
  id: string;
  name: string;
  brand?: string;
  inStock?: boolean;
  lots?: InventoryLot[];
}

/** The part of the catalogue that recipes take ingredients from. */
export interface InventoryCatalog {
  malts: StockedIngredient[];
  hops: StockedIngredient[];
  yeasts: StockedIngredient[];
  adjuncts: StockedIngredient[];
  salts: StockedIngredient[];
  agingIngredients?: StockedIngredient[];
}

export interface IngredientDemand {
  type: IngredientCatalogType;
  ingredientId: string;
  amount: number;
  unit: InventoryUnit;
}

/**
 * - `enough` / `short`: the ingredient has quantities, and they cover the need or not.
 * - `marked`: the user marked it as in stock without saying how much.
 * - `unit`: there is stock, but in a unit that cannot be compared, such as sachets without their weight.
 * - `none`: the user does not have it.
 */
export type RequirementState = 'enough' | 'short' | 'marked' | 'unit' | 'none';

export interface IngredientRequirement extends IngredientDemand {
  name: string;
  brand: string;
  available: number;
  missing: number;
  state: RequirementState;
}

export const INGREDIENT_TYPES: { type: IngredientCatalogType; label: string }[] = [
  { type: 'malts', label: 'Maltas' },
  { type: 'hops', label: 'Lúpulos' },
  { type: 'yeasts', label: 'Levaduras' },
  { type: 'adjuncts', label: 'Adjuntos' },
  { type: 'salts', label: 'Sales' },
  { type: 'aging', label: 'Aging' },
];

/** Differences below this are rounding, for example from thirds of a sachet. */
const TOLERANCE = 0.05;
const EXPIRY_WARNING_DAYS = 60;

export function ingredientsOfType(
  catalog: InventoryCatalog,
  type: IngredientCatalogType,
): StockedIngredient[] {
  return (type === 'aging' ? catalog.agingIngredients : catalog[type]) ?? [];
}

/** Converts to the units that the inventory stores. Null for a unit that it does not know. */
export function toInventoryAmount(
  amount: number | string | null | undefined,
  unit: string,
): { amount: number; unit: InventoryUnit } | null {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  switch (unit) {
    case 'kg':
      return { amount: value * 1000, unit: 'g' };
    case 'l':
      return { amount: value * 1000, unit: 'ml' };
    case 'g':
    case 'ml':
    case 'ud':
      return { amount: value, unit };
    case 'paquetes':
      return { amount: value, unit: 'ud' };
    default:
      return null;
  }
}

export function formatAmount(amount: number, unit: InventoryUnit, language = 'es'): string {
  const large = unit !== 'ud' && Math.abs(amount) >= 1000;
  const value = new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(
    large ? amount / 1000 : amount,
  );
  return `${value} ${large ? (unit === 'g' ? 'kg' : 'L') : unit === 'ud' ? 'ud.' : unit}`;
}

export function hasQuantities(item: StockedIngredient | undefined): boolean {
  return Boolean(item?.lots?.length);
}

/** Total stock in `unit`, or null when no lot can be compared with it. */
export function availableIn(lots: InventoryLot[], unit: InventoryUnit): number | null {
  const comparable = lots
    .map((lot) => {
      if (lot.unit === unit) return lot.quantity;
      return lot.unit === 'ud' && lot.unitSize && lot.unitSizeUnit === unit
        ? lot.quantity * lot.unitSize
        : null;
    })
    .filter((quantity) => quantity !== null);
  return comparable.length ? comparable.reduce((sum, quantity) => sum + quantity, 0) : null;
}

/** "5,2 kg", "3 ud." or both when the lots use different units. Empty when nothing is left. */
export function stockLabel(lots: InventoryLot[] | undefined, language = 'es'): string {
  const totals = new Map<InventoryUnit, number>();
  for (const lot of lots ?? []) {
    if (lot.quantity > 0) totals.set(lot.unit, (totals.get(lot.unit) ?? 0) + lot.quantity);
  }
  return [...totals].map(([unit, amount]) => formatAmount(amount, unit, language)).join(' + ');
}

/** Whole days from today until the date; negative once it has passed. */
export function daysUntil(date: string, today = new Date()): number {
  const [year, month, day] = date.split('-').map(Number);
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.UTC(year, month - 1, day) - start) / 86_400_000);
}

export function expiryState(lot: InventoryLot, today = new Date()): 'expired' | 'soon' | null {
  if (!lot.expiresOn || lot.quantity <= 0) return null;
  const days = daysUntil(lot.expiresOn, today);
  if (days < 0) return 'expired';
  return days <= EXPIRY_WARNING_DAYS ? 'soon' : null;
}

function demand(
  type: IngredientCatalogType | undefined,
  ingredientId: string | null | undefined,
  amount: number | null | undefined,
  unit: string | undefined,
): IngredientDemand[] {
  const converted = toInventoryAmount(amount, unit ?? '');
  return type && ingredientId && converted ? [{ type, ingredientId, ...converted }] : [];
}

/** Everything a recipe needs from the catalogue. Ingredients written as free text cannot be linked. */
export function recipeDemands(recipe: Recipe): IngredientDemand[] {
  const addition = (
    item: { type?: 'lúpulo' | 'adjunto'; hopId?: string; adjunctId?: string },
    amount: number,
    unit: string,
  ) =>
    item.type === 'adjunto'
      ? demand('adjuncts', item.adjunctId, amount, unit)
      : demand('hops', item.hopId, amount, unit);
  return total([
    ...recipe.malts.flatMap((item) => demand('malts', item.maltId, item.amountKg, 'kg')),
    ...recipe.hops.flatMap((item) => addition(item, item.amountG, 'g')),
    ...(recipe.maturationAdditions ?? []).flatMap((item) => addition(item, item.amount, item.unit)),
    ...(recipe.yeasts ?? []).flatMap((item) => demand('yeasts', item.yeastId, item.amount, item.unit)),
    ...(recipe.waterAdditions ?? []).flatMap((item) => demand('salts', item.saltId, item.amountG, 'g')),
  ]);
}

/** Same rules as the server: a substituted ingredient and a cancelled task use no stock. */
export function brewDayDemands(
  day: Pick<BrewDay, 'malts' | 'hops' | 'yeasts' | 'additions' | 'tasks'>,
): IngredientDemand[] {
  return total([
    ...day.malts
      .filter((item) => !item.substituteName)
      .flatMap((item) => demand('malts', item.ingredientId, item.actualAmountKg, 'kg')),
    ...day.hops
      .filter((item) => !item.substituteName)
      .flatMap((item) => demand('hops', item.ingredientId, item.actualAmountG, 'g')),
    ...day.yeasts.flatMap((item) => demand('yeasts', item.ingredientId, item.actualAmount, item.unit)),
    ...day.additions.flatMap((item) =>
      demand(item.ingredientType, item.ingredientId, item.actualAmountG, 'g'),
    ),
    ...day.tasks
      .filter((item) => item.status !== 'cancelada')
      .flatMap((item) => demand(item.ingredientType, item.ingredientId, item.amount, item.unit)),
  ]);
}

/** Adds up the demands for the same ingredient and unit. */
export function total(demands: IngredientDemand[]): IngredientDemand[] {
  const totals = new Map<string, IngredientDemand>();
  for (const item of demands) {
    const key = `${item.type}/${item.ingredientId}/${item.unit}`;
    const previous = totals.get(key);
    totals.set(key, previous ? { ...item, amount: previous.amount + item.amount } : item);
  }
  return [...totals.values()];
}

export function checkStock(
  demands: IngredientDemand[],
  catalog: InventoryCatalog,
): IngredientRequirement[] {
  return demands.map((item) => {
    const ingredient = ingredientsOfType(catalog, item.type).find(
      (candidate) => candidate.id === item.ingredientId,
    );
    const lots = (ingredient?.lots ?? []).filter((lot) => lot.quantity > 0);
    const available = availableIn(lots, item.unit);
    const base = {
      ...item,
      name: ingredient?.name ?? item.ingredientId,
      brand: ingredient?.brand ?? '',
      available: available ?? 0,
    };
    if (!hasQuantities(ingredient)) {
      return ingredient?.inStock
        ? { ...base, missing: 0, state: 'marked' as const }
        : { ...base, missing: item.amount, state: 'none' as const };
    }
    if (!lots.length) return { ...base, missing: item.amount, state: 'none' as const };
    if (available === null) return { ...base, missing: 0, state: 'unit' as const };
    const missing = item.amount - available;
    return missing > TOLERANCE
      ? { ...base, missing, state: 'short' as const }
      : { ...base, missing: 0, state: 'enough' as const };
  });
}
