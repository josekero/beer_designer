import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRepositoryService } from '../../core/services/api-repository.service';
import { CatalogService } from '../../core/services/catalog.service';
import { NotificationService } from '../../core/services/notification.service';
import { RecipeStoreService } from '../../core/services/recipe-store.service';
import { InventoryPage } from './inventory-page';

describe('InventoryPage', () => {
  const lot = { id: 'lot', ingredientType: 'malts', ingredientId: 'pale', quantity: 6000, unit: 'g', lotNumber: '', notes: '' };
  const catalog = {
    malts: [{ id: 'pale', name: 'Pale Ale', brand: 'Crisp', inStock: true, lots: [lot] }, { id: 'oats', name: 'Avena', inStock: false, lots: [] }],
    hops: [{ id: 'citra', name: 'Citra', brand: 'Yakima', inStock: false, lots: [] }],
    yeasts: [{ id: 'us-05', name: 'US-05', inStock: true, lots: [] }], adjuncts: [], salts: [], agingIngredients: [],
  };
  const recipe = {
    id: 'ipa', name: 'IPA', batchVolumeL: 20, malts: [{ maltId: 'pale', amountKg: 5, notes: '' }],
    hops: [{ type: 'lúpulo', hopId: 'citra', amountG: 40 }], yeasts: [{ yeastId: 'us-05', amount: 11.5, unit: 'g' }],
    maturationAdditions: [], waterAdditions: [],
  };
  const notifications = { success: vi.fn(), error: vi.fn() };

  const create = (query: Record<string, string> = {}) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        { provide: ApiRepositoryService, useValue: {} },
        { provide: CatalogService, useValue: { catalog$: of(catalog), refreshInventory: vi.fn() } },
        { provide: RecipeStoreService, useValue: { loadInitialRecipes: () => of([recipe]) } },
        { provide: NotificationService, useValue: notifications },
      ],
    });
    const fixture = TestBed.createComponent(InventoryPage);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it('muestra solo lo que tienes, con cantidad o con la marca manual', () => {
    const fixture = create();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('6 kg');
    expect(text).toContain('Sin cantidad');
    expect(text).not.toContain('Avena');

    fixture.componentInstance.search.set('crisp');
    expect(fixture.componentInstance.groups().map((group) => group.type)).toEqual(['malts']);
    fixture.componentInstance.toggle('malts', catalog.malts[0] as never);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.stock-item app-inventory-lots')).toHaveLength(1);
  });

  it('calcula la compra de la receta recibida y la multiplica por las veces', async () => {
    const page = create({ recipe: 'ipa' }).componentInstance;
    expect(page.tab()).toBe('shopping');
    expect(page.shopping().map((group) => group.label)).toEqual(['Lúpulos']);
    expect(page.toCheck().map((item) => item.name)).toEqual(['US-05']);

    page.setBatches('ipa', 2);
    page.setBatches('ipa', 0);
    expect(page.shopping()[0].items[0]).toMatchObject({ name: 'Pale Ale', missing: 4000 });

    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await page.copyShoppingList();
    expect(writeText).toHaveBeenCalledWith('Maltas\n- 4 kg Pale Ale (Crisp)\n\nLúpulos\n- 80 g Citra (Yakima)');
    writeText.mockReturnValue(Promise.reject(new Error('sin permiso')));
    await page.copyShoppingList();
    expect(notifications.error).toHaveBeenCalled();

    page.toggleRecipe('ipa', false);
    expect(page.shopping()).toEqual([]);
    page.toggleRecipe('ipa', true);
    expect(page.chosen()).toBe(1);
  });

  it('elige el ingrediente de una compra nueva', () => {
    const page = create().componentInstance;
    page.changeAddType('hops');
    expect(page.addItems().map((item) => item.id)).toEqual(['citra']);
    page.addId.set('citra');
    expect(page.addItem()?.name).toBe('Citra');
    page.changeAddType('malts');
    expect(page.addItem()).toBeUndefined();
  });
});
