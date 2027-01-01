import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { take } from 'rxjs';
import { ApiRepositoryService } from '../../../core/services/api-repository.service';
import { ApplicationSettingsService } from '../../../core/services/application-settings.service';
import { CatalogService } from '../../../core/services/catalog.service';
import { NotificationService } from '../../../core/services/notification.service';
import { IngredientCatalogType, InventoryLot } from '../../../models/brewing.models';
import { StockedIngredient, expiryState, formatAmount, toInventoryAmount } from '../../inventory';
import { UiTranslatePipe } from '../../pipes/ui-translate.pipe';

type EntryUnit = 'kg' | 'g' | 'l' | 'ml' | 'ud';

const ENTRY_UNITS: Record<IngredientCatalogType, EntryUnit[]> = {
  malts: ['kg', 'g'],
  hops: ['g', 'kg'],
  yeasts: ['ud', 'g', 'ml'],
  adjuncts: ['g', 'kg', 'ml', 'l', 'ud'],
  salts: ['g', 'kg'],
  aging: ['ud', 'g', 'kg'],
};
const UNIT_LABELS: Record<EntryUnit, string> = { kg: 'kg', g: 'g', l: 'L', ml: 'ml', ud: 'unidades' };

/** Lists the lots of one ingredient and lets the user add, correct and delete them. */
@Component({
  selector: 'app-inventory-lots',
  imports: [DatePipe, ReactiveFormsModule, UiTranslatePipe],
  templateUrl: './inventory-lots.html',
  styleUrl: './inventory-lots.scss',
})
export class InventoryLots {
  private readonly api = inject(ApiRepositoryService);
  private readonly catalog = inject(CatalogService);
  private readonly notifications = inject(NotificationService);
  private readonly settings = inject(ApplicationSettingsService);
  private readonly fb = inject(FormBuilder);

  readonly type = input.required<IngredientCatalogType>();
  readonly item = input.required<StockedIngredient>();

  readonly formOpen = signal(false);
  readonly editing = signal<InventoryLot | null>(null);
  readonly saving = signal(false);
  readonly lots = computed(() => this.item().lots ?? []);
  readonly units = computed(() => ENTRY_UNITS[this.type()]);
  readonly expiryState = expiryState;

  readonly form = this.fb.group({
    quantity: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
    unit: this.fb.nonNullable.control<EntryUnit>('g'),
    unitSize: this.fb.control<number | null>(null, Validators.min(0.001)),
    unitSizeUnit: this.fb.nonNullable.control<'g' | 'ml'>('g'),
    lotNumber: this.fb.nonNullable.control(''),
    expiresOn: this.fb.nonNullable.control(''),
    notes: this.fb.nonNullable.control(''),
  });

  constructor() {
    const ingredient = computed(() => `${this.type()}/${this.item().id}`);
    effect(() => {
      ingredient();
      untracked(() => this.close());
    });
  }

  unitLabel(unit: EntryUnit): string {
    return this.type() === 'yeasts' && unit === 'ud' ? 'sobres' : UNIT_LABELS[unit];
  }

  amount(lot: InventoryLot): string {
    const language = this.settings.language();
    const content =
      lot.unitSize && lot.unitSizeUnit
        ? ` × ${formatAmount(lot.unitSize, lot.unitSizeUnit, language)}`
        : '';
    return formatAmount(lot.quantity, lot.unit, language) + content;
  }

  openNew(): void {
    this.editing.set(null);
    this.form.reset({
      quantity: null,
      unit: this.units()[0],
      unitSize: this.type() === 'yeasts' ? 11.5 : null,
      unitSizeUnit: 'g',
    });
    this.form.controls.unit.enable();
    this.formOpen.set(true);
  }

  edit(lot: InventoryLot): void {
    const unit: EntryUnit = lot.unit === 'g' && this.units()[0] === 'kg' ? 'kg' : lot.unit;
    this.editing.set(lot);
    this.form.reset({
      quantity: unit === 'kg' ? lot.quantity / 1000 : lot.quantity,
      unit,
      unitSize: lot.unitSize ?? null,
      unitSizeUnit: lot.unitSizeUnit ?? 'g',
      lotNumber: lot.lotNumber,
      expiresOn: lot.expiresOn ?? '',
      notes: lot.notes,
    });
    // Brew days may have taken stock from this lot, so its unit cannot change.
    this.form.controls.unit.disable();
    this.formOpen.set(true);
  }

  close(): void {
    this.formOpen.set(false);
    this.editing.set(null);
  }

  save(): void {
    const value = this.form.getRawValue();
    const editing = this.editing();
    // A lot can be corrected to zero, but adding an empty one makes no sense.
    const quantity =
      editing && value.quantity === 0
        ? { amount: 0, unit: editing.unit }
        : toInventoryAmount(value.quantity, value.unit);
    if (this.form.invalid || !quantity) {
      this.form.markAllAsTouched();
      this.notifications.error('Escribe una cantidad válida.');
      return;
    }
    const counted = quantity.unit === 'ud' && Boolean(value.unitSize);
    const lot = {
      ingredientType: this.type(),
      ingredientId: this.item().id,
      quantity: quantity.amount,
      unit: quantity.unit,
      unitSize: counted ? value.unitSize : null,
      unitSizeUnit: counted ? value.unitSizeUnit : null,
      lotNumber: value.lotNumber,
      expiresOn: value.expiresOn || null,
      notes: value.notes,
    };
    const request = editing
      ? this.api.updateInventoryLot({ ...lot, id: editing.id })
      : this.api.createInventoryLot(lot);
    this.saving.set(true);
    request.pipe(take(1)).subscribe({
      next: () => {
        this.saving.set(false);
        this.close();
        this.catalog.refreshInventory();
        this.notifications.success(`${this.item().name}: existencias guardadas.`);
      },
      error: (error: { error?: { message?: string } }) => {
        this.saving.set(false);
        this.notifications.error(error.error?.message || 'No se pudieron guardar las existencias.');
      },
    });
  }

  remove(lot: InventoryLot): void {
    if (!globalThis.confirm(`¿Borrar ${this.amount(lot)} de ${this.item().name} del inventario?`)) return;
    this.api
      .deleteInventoryLot(lot.id)
      .pipe(take(1))
      .subscribe({
        next: () => {
          this.close();
          this.catalog.refreshInventory();
          this.notifications.success(`${this.item().name}: existencias borradas.`);
        },
        error: () => this.notifications.error('No se pudieron borrar las existencias.'),
      });
  }
}
