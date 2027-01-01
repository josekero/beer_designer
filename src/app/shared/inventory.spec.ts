import { describe, expect, it } from 'vitest';
import { InventoryLot, Recipe } from '../models/brewing.models';
import {
  InventoryCatalog, availableIn, brewDayDemands, checkStock, daysUntil, expiryState, formatAmount, recipeDemands,
  stockLabel, toInventoryAmount,
} from './inventory';

const lot = (values: Partial<InventoryLot>): InventoryLot => ({
  id: 'lot', ingredientType: 'malts', ingredientId: 'pale', quantity: 1000, unit: 'g', lotNumber: '', notes: '', ...values,
});
const sachets = (quantity: number) => lot({ quantity, unit: 'ud', unitSize: 11.5, unitSizeUnit: 'g' });

describe('inventory', () => {
  it('convierte y muestra cantidades', () => {
    expect(toInventoryAmount(4.8, 'kg')).toEqual({ amount: 4800, unit: 'g' });
    expect(toInventoryAmount('2', 'paquetes')).toEqual({ amount: 2, unit: 'ud' });
    expect(toInventoryAmount(1.5, 'l')).toEqual({ amount: 1500, unit: 'ml' });
    expect(toInventoryAmount(0, 'g')).toBeNull();
    expect(toInventoryAmount(3, 'cucharadas')).toBeNull();
    expect(formatAmount(5250, 'g')).toBe('5,25 kg');
    expect(formatAmount(80, 'g')).toBe('80 g');
    expect(formatAmount(1500, 'ml', 'en')).toBe('1.5 L');
    expect(stockLabel([lot({}), lot({ quantity: 500 }), sachets(2), lot({ quantity: 0 })])).toBe('1,5 kg + 2 ud.');
    expect(stockLabel(undefined)).toBe('');
  });

  it('suma solo los lotes que se pueden comparar', () => {
    expect(availableIn([lot({ quantity: 5 }), sachets(2)], 'g')).toBe(28);
    expect(availableIn([lot({ unit: 'ud', quantity: 2 })], 'g')).toBeNull();
    expect(availableIn([], 'g')).toBeNull();
  });

  it('avisa de lo caducado y de lo que caduca pronto, salvo que esté agotado', () => {
    const today = new Date(2026, 11, 31, 23, 30);
    expect(daysUntil('2027-01-01', today)).toBe(1);
    expect(expiryState(lot({ expiresOn: '2026-12-30' }), today)).toBe('expired');
    expect(expiryState(lot({ expiresOn: '2026-12-31' }), today)).toBe('soon');
    expect(expiryState(lot({ expiresOn: '2028-01-01' }), today)).toBeNull();
    expect(expiryState(lot({ expiresOn: '2026-01-01', quantity: 0 }), today)).toBeNull();
    expect(expiryState(lot({}), today)).toBeNull();
  });

  it('reúne lo que pide una receta sumando las adiciones repetidas', () => {
    const recipe = {
      malts: [{ maltId: 'pale', amountKg: 4.8, notes: '' }],
      hops: [
        { type: 'lúpulo', hopId: 'citra', amountG: 30 }, { hopId: 'citra', amountG: 20 },
        { type: 'adjunto', hopId: 'citra', adjunctId: 'cacao', amountG: 5 },
      ],
      yeasts: [{ yeastId: 'us-05', amount: 1, unit: 'paquetes' }],
      maturationAdditions: [
        { type: 'lúpulo', hopId: 'citra', amount: 0.1, unit: 'kg' }, { type: 'adjunto', name: 'Texto libre', amount: 5, unit: 'g' },
      ],
      waterAdditions: [{ saltId: 'gypsum', name: 'Gypsum', amountG: 5 }, { name: 'Baking soda', amountG: 1 }],
    } as unknown as Recipe;

    expect(recipeDemands(recipe)).toEqual([
      { type: 'malts', ingredientId: 'pale', amount: 4800, unit: 'g' },
      { type: 'hops', ingredientId: 'citra', amount: 150, unit: 'g' },
      { type: 'adjuncts', ingredientId: 'cacao', amount: 5, unit: 'g' },
      { type: 'yeasts', ingredientId: 'us-05', amount: 1, unit: 'ud' },
      { type: 'salts', ingredientId: 'gypsum', amount: 5, unit: 'g' },
    ]);
  });

  it('no cuenta sustituciones ni tareas canceladas de una elaboración', () => {
    const task = { taskDate: '', taskTime: '', type: 'dry hop' as const, title: '', notes: '', ingredientType: 'hops' as const, ingredientId: 'citra', amount: 50, unit: 'g' };
    expect(brewDayDemands({
      malts: [{ ingredientName: 'Pale', ingredientId: 'pale', actualAmountKg: 4, substituteName: 'Otra', notes: '' }],
      hops: [], yeasts: [], additions: [],
      tasks: [{ ...task, status: 'cancelada' }, { ...task, status: 'pendiente' }],
    })).toEqual([{ type: 'hops', ingredientId: 'citra', amount: 50, unit: 'g' }]);
  });

  it('distingue lo que hay, lo que falta y lo que no se puede saber', () => {
    const catalog: InventoryCatalog = {
      malts: [
        { id: 'enough', name: 'A', lots: [lot({ quantity: 5000 })] }, { id: 'short', name: 'B', lots: [lot({ quantity: 700 })] },
        { id: 'marked', name: 'C', inStock: true, lots: [] }, { id: 'none', name: 'D' },
        { id: 'spent', name: 'E', lots: [lot({ quantity: 0 })] }, { id: 'unit', name: 'F', lots: [lot({ unit: 'ud', quantity: 1 })] },
      ],
      hops: [], yeasts: [], adjuncts: [], salts: [],
    };
    const result = checkStock(
      ['enough', 'short', 'marked', 'none', 'spent', 'unit', 'desconocida'].map((ingredientId) => ({ type: 'malts' as const, ingredientId, amount: 1000, unit: 'g' as const })),
      catalog,
    );
    expect(result.map((item) => [item.ingredientId, item.state, item.missing])).toEqual([
      ['enough', 'enough', 0], ['short', 'short', 300], ['marked', 'marked', 0], ['none', 'none', 1000],
      ['spent', 'none', 1000], ['unit', 'unit', 0], ['desconocida', 'none', 1000],
    ]);
  });
});
