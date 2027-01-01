import { Component, computed, inject, input } from '@angular/core';
import { ApplicationSettingsService } from '../../../core/services/application-settings.service';
import { IngredientRequirement, formatAmount } from '../../inventory';
import { UiTranslatePipe } from '../../pipes/ui-translate.pipe';

/** Says which ingredients are missing. It only informs: a recipe can always be designed and brewed. */
@Component({
  selector: 'app-stock-check',
  imports: [UiTranslatePipe],
  template: `
    @if (requirements().length) {
      <p class="headline" [class.complete]="!pending().length">
        <span class="material-symbols-rounded" aria-hidden="true">{{ pending().length ? 'shopping_cart' : 'check_circle' }}</span>
        {{ covered() }} {{ 'de' | uiTranslate }} {{ requirements().length }} {{ 'ingredientes disponibles' | uiTranslate }}
      </p>
      <ul>
        @for (item of pending(); track item.type + item.ingredientId + item.unit) {
          <li [attr.data-state]="item.state">
            <strong>{{ item.name }}</strong>
            <span>{{ detail(item) }}</span>
          </li>
        }
      </ul>
    } @else {
      <p class="empty">{{ 'No hay ingredientes del catálogo que comprobar.' | uiTranslate }}</p>
    }
  `,
  styleUrl: './stock-check.scss',
})
export class StockCheck {
  private readonly settings = inject(ApplicationSettingsService);
  readonly requirements = input.required<IngredientRequirement[]>();
  readonly pending = computed(() =>
    this.requirements().filter((item) => item.state !== 'enough' && item.state !== 'marked'),
  );
  readonly covered = computed(() => this.requirements().length - this.pending().length);

  detail(item: IngredientRequirement): string {
    const language = this.settings.language();
    const text = (source: string) => this.settings.translate(source);
    const amount = (value: number) => formatAmount(value, item.unit, language);
    switch (item.state) {
      case 'short':
        return `${text('Faltan')} ${amount(item.missing)} · ${text('tienes')} ${amount(item.available)}`;
      case 'unit':
        return `${text('Necesitas')} ${amount(item.amount)} · ${text('tu stock está en otra unidad')}`;
      default:
        return `${text('No lo tienes')} · ${text('necesitas')} ${amount(item.amount)}`;
    }
  }
}
