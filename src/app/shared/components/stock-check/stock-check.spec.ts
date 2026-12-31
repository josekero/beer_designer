import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { IngredientRequirement } from '../../inventory';
import { StockCheck } from './stock-check';

describe('StockCheck', () => {
  const requirement = (values: Partial<IngredientRequirement>): IngredientRequirement => ({
    type: 'malts', ingredientId: values.name ?? 'a', name: 'A', brand: '', amount: 5000, unit: 'g', available: 0, missing: 0, state: 'enough', ...values,
  });

  it('cuenta lo disponible y explica lo que falta', () => {
    const fixture = TestBed.createComponent(StockCheck);
    fixture.componentRef.setInput('requirements', [
      requirement({ name: 'Pale' }), requirement({ name: 'Marcada', state: 'marked' }),
      requirement({ name: 'Munich', state: 'short', available: 2000, missing: 3000 }),
      requirement({ name: 'Trigo', state: 'none', missing: 5000 }), requirement({ name: 'Sobre', state: 'unit' }),
    ]);
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent.replace(/\s+/g, ' ');
    expect(text).toContain('2 de 5 ingredientes disponibles');
    expect(text).toContain('Faltan 3 kg · tienes 2 kg');
    expect(text).toContain('No lo tienes · necesitas 5 kg');
    expect(text).toContain('tu stock está en otra unidad');
    expect(text).not.toContain('Marcada');

    fixture.componentRef.setInput('requirements', []);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No hay ingredientes');
  });
});
