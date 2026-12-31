import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApplicationSettingsService } from '../../core/services/application-settings.service';
import { CatalogService } from '../../core/services/catalog.service';
import { NotificationService } from '../../core/services/notification.service';
import { RecipeStoreService } from '../../core/services/recipe-store.service';
import { IngredientCatalogType } from '../../models/brewing.models';
import { IngredientPicker } from '../../shared/components/ingredient-picker/ingredient-picker';
import { InventoryLots } from '../../shared/components/inventory-lots/inventory-lots';
import {
  INGREDIENT_TYPES, IngredientRequirement, StockedIngredient, checkStock, expiryState, formatAmount, hasQuantities,
  ingredientsOfType, recipeDemands, stockLabel, total,
} from '../../shared/inventory';
import { UiTranslatePipe } from '../../shared/pipes/ui-translate.pipe';
import { matchesSearch } from '../../shared/search';

/** What the user owns, and what to buy for the recipes they want to brew. */
@Component({
  selector: 'app-inventory-page',
  imports: [FormsModule, RouterLink, IngredientPicker, InventoryLots, UiTranslatePipe],
  templateUrl: './inventory-page.html',
  styleUrl: './inventory-page.scss',
})
export class InventoryPage {
  private readonly settings = inject(ApplicationSettingsService);
  private readonly notifications = inject(NotificationService);
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;

  readonly types = INGREDIENT_TYPES;
  readonly catalog = toSignal(inject(CatalogService).catalog$);
  readonly recipes = toSignal(inject(RecipeStoreService).loadInitialRecipes(), { initialValue: [] });

  readonly tab = signal<'stock' | 'shopping'>(this.query.get('recipe') ? 'shopping' : 'stock');
  readonly search = signal('');
  readonly expanded = signal('');

  readonly addType = signal<IngredientCatalogType>('malts');
  readonly addId = signal('');
  readonly addItems = computed(() =>
    this.ingredients(this.addType()).map((item) => ({
      id: item.id, label: item.name, meta: item.brand, inStock: item.inStock, stock: this.amount(item),
    })),
  );
  readonly addItem = computed(() => this.ingredients(this.addType()).find((item) => item.id === this.addId()));

  /** Batches to brew of each chosen recipe. */
  readonly batches = signal<Record<string, number>>(
    Object.fromEntries(this.query.getAll('recipe').map((id) => [id, 1])),
  );

  readonly groups = computed(() =>
    INGREDIENT_TYPES.map(({ type, label }) => ({
      type,
      label,
      items: this.ingredients(type)
        .filter((item) => item.inStock || hasQuantities(item))
        .filter((item) => matchesSearch(`${item.name} ${item.brand ?? ''}`, this.search())),
    })).filter((group) => group.items.length),
  );

  readonly requirements = computed<IngredientRequirement[]>(() => {
    const catalog = this.catalog();
    if (!catalog) return [];
    const batches = this.batches();
    return checkStock(
      total(
        this.recipes()
          .filter((recipe) => batches[recipe.id])
          .flatMap((recipe) =>
            recipeDemands(recipe).map((item) => ({ ...item, amount: item.amount * batches[recipe.id] })),
          ),
      ),
      catalog,
    );
  });
  readonly shopping = computed(() =>
    INGREDIENT_TYPES.map(({ type, label }) => ({
      label,
      items: this.requirements().filter((item) => item.type === type && item.missing > 0),
    })).filter((group) => group.items.length),
  );
  /** Ingredients whose quantity the application cannot check for the user. */
  readonly toCheck = computed(() =>
    this.requirements().filter((item) => item.state === 'marked' || item.state === 'unit'),
  );
  readonly chosen = computed(() => Object.keys(this.batches()).length);

  amount(item: StockedIngredient): string {
    return stockLabel(item.lots, this.settings.language());
  }

  format(value: number, item: IngredientRequirement): string {
    return formatAmount(value, item.unit, this.settings.language());
  }

  hasQuantities = hasQuantities;

  expiry(item: StockedIngredient): 'expired' | 'soon' | null {
    const states = (item.lots ?? []).map((lot) => expiryState(lot));
    return states.includes('expired') ? 'expired' : states.includes('soon') ? 'soon' : null;
  }

  toggle(type: IngredientCatalogType, item: StockedIngredient): void {
    const key = `${type}/${item.id}`;
    this.expanded.update((current) => (current === key ? '' : key));
  }

  changeAddType(type: IngredientCatalogType): void {
    this.addType.set(type);
    this.addId.set('');
  }

  toggleRecipe(id: string, selected: boolean): void {
    this.batches.update(({ [id]: _, ...others }) => (selected ? { ...others, [id]: 1 } : others));
  }

  setBatches(id: string, value: number): void {
    if (value > 0) this.batches.update((current) => ({ ...current, [id]: value }));
  }

  async copyShoppingList(): Promise<void> {
    const text = this.shopping()
      .map((group) =>
        [
          this.settings.translate(group.label),
          ...group.items.map((item) =>
            `- ${this.format(item.missing, item)} ${item.name}${item.brand ? ` (${item.brand})` : ''}`,
          ),
        ].join('\n'),
      )
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      this.notifications.success('Lista de la compra copiada.');
    } catch {
      this.notifications.error('El navegador no permitió copiar la lista.');
    }
  }

  private ingredients(type: IngredientCatalogType): StockedIngredient[] {
    const catalog = this.catalog();
    return catalog ? ingredientsOfType(catalog, type) : [];
  }
}
