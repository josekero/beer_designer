import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRepositoryService } from '../../../core/services/api-repository.service';
import { CatalogService } from '../../../core/services/catalog.service';
import { NotificationService } from '../../../core/services/notification.service';
import { InventoryLot } from '../../../models/brewing.models';
import { InventoryLots } from './inventory-lots';

describe('InventoryLots', () => {
  const sack: InventoryLot = { id: 'sack', ingredientType: 'malts', ingredientId: 'pale', quantity: 24500, unit: 'g', lotNumber: 'L1', expiresOn: '2020-01-01', notes: '' };
  const api = { createInventoryLot: vi.fn(), updateInventoryLot: vi.fn(), deleteInventoryLot: vi.fn() };
  const refreshInventory = vi.fn();
  const notifications = { success: vi.fn(), error: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    api.createInventoryLot.mockReturnValue(of(sack));
    api.updateInventoryLot.mockReturnValue(of(sack));
    api.deleteInventoryLot.mockReturnValue(of(undefined));
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiRepositoryService, useValue: api },
        { provide: CatalogService, useValue: { refreshInventory } },
        { provide: NotificationService, useValue: notifications },
      ],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  const create = (type: 'malts' | 'yeasts', lots: InventoryLot[] = []) => {
    const fixture = TestBed.createComponent(InventoryLots);
    fixture.componentRef.setInput('type', type);
    fixture.componentRef.setInput('item', { id: type === 'malts' ? 'pale' : 'us-05', name: 'Ingrediente', lots });
    fixture.detectChanges();
    return fixture;
  };

  it('guarda un saco en gramos aunque se escriba en kilos', () => {
    const component = create('malts').componentInstance;
    component.openNew();
    component.form.patchValue({ quantity: 25, lotNumber: 'A-1', expiresOn: '2028-05-01' });
    component.save();

    expect(api.createInventoryLot).toHaveBeenCalledWith(expect.objectContaining({
      ingredientType: 'malts', ingredientId: 'pale', quantity: 25000, unit: 'g', unitSize: null, lotNumber: 'A-1', expiresOn: '2028-05-01',
    }));
    expect(refreshInventory).toHaveBeenCalledOnce();
    expect(component.formOpen()).toBe(false);
  });

  it('cuenta la levadura en sobres con su peso', () => {
    const component = create('yeasts').componentInstance;
    component.openNew();
    expect(component.unitLabel('ud')).toBe('sobres');
    component.form.patchValue({ quantity: 3 });
    component.save();
    expect(api.createInventoryLot).toHaveBeenCalledWith(expect.objectContaining({ quantity: 3, unit: 'ud', unitSize: 11.5, unitSizeUnit: 'g', expiresOn: null }));
  });

  it('corrige lo que queda, también a cero, sin cambiar la unidad', () => {
    const fixture = create('malts', [sack]);
    const component = fixture.componentInstance;
    expect(fixture.nativeElement.textContent).toContain('24,5 kg');
    expect(fixture.nativeElement.textContent).toContain('Caducó el');
    component.edit(sack);
    expect(component.form.getRawValue()).toMatchObject({ quantity: 24.5, unit: 'kg' });
    expect(component.form.controls.unit.disabled).toBe(true);
    component.form.patchValue({ quantity: 0 });
    component.save();
    expect(api.updateInventoryLot).toHaveBeenCalledWith(expect.objectContaining({ id: 'sack', quantity: 0, unit: 'g' }));
  });

  it('rechaza cantidades vacías o negativas y muestra el error del servidor', () => {
    const component = create('malts').componentInstance;
    component.openNew();
    for (const quantity of [null, 0, -2]) {
      component.form.patchValue({ quantity });
      component.save();
    }
    expect(api.createInventoryLot).not.toHaveBeenCalled();

    api.createInventoryLot.mockReturnValue(throwError(() => ({ error: { message: 'La cantidad no es válida' } })));
    component.form.patchValue({ quantity: 1 });
    component.save();
    expect(notifications.error).toHaveBeenLastCalledWith('La cantidad no es válida');
    expect(component.saving()).toBe(false);
  });

  it('borra solo tras confirmar y cierra el formulario al cambiar de ingrediente', () => {
    const fixture = create('malts', [sack]);
    const component = fixture.componentInstance;
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    component.remove(sack);
    expect(api.deleteInventoryLot).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    component.remove(sack);
    expect(api.deleteInventoryLot).toHaveBeenCalledWith('sack');

    component.openNew();
    fixture.componentRef.setInput('item', { id: 'otra', name: 'Otra' });
    fixture.detectChanges();
    expect(component.formOpen()).toBe(false);
  });
});
