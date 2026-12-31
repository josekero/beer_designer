//------------------------------------------------
//
// Jose Antonio Quero, @ 10 July 2026
// Latest Revision: 10 July 2026
//
//------------------------------------------------

import { Injectable, effect, inject } from '@angular/core';
import { Subject, combineLatest, map, merge, shareReplay, startWith, switchMap } from 'rxjs';
import { ApiRepositoryService } from './api-repository.service';
import { IngredientCatalogType, IngredientStock, InventoryLot } from '../../models/brewing.models';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly repository = inject(ApiRepositoryService);
  private readonly auth = inject(AuthService);
  private readonly refreshSubject = new Subject<void>();
  private readonly inventoryRefresh = new Subject<void>();
  private readonly refresh$ = this.refreshSubject.pipe(startWith(undefined));

  constructor() {
    effect(() => {
      this.auth.user()?.id;
      this.refreshSubject.next();
    });
  }

  readonly hops$ = this.refresh$.pipe(switchMap(() => this.repository.getHops()), shareReplay(1));
  readonly malts$ = this.refresh$.pipe(switchMap(() => this.repository.getMalts()), shareReplay(1));
  readonly yeasts$ = this.refresh$.pipe(switchMap(() => this.repository.getYeasts()), shareReplay(1));
  readonly adjuncts$ = this.refresh$.pipe(switchMap(() => this.repository.getAdjuncts()), shareReplay(1));
  readonly agingIngredients$ = this.refresh$.pipe(switchMap(() => this.repository.getAgingIngredients()), shareReplay(1));
  readonly waterProfiles$ = this.refresh$.pipe(switchMap(() => this.repository.getWaterProfiles()), shareReplay(1));
  readonly salts$=this.refresh$.pipe(switchMap(()=>this.repository.getSalts()),shareReplay(1));
  private readonly inventory$ = merge(this.refresh$, this.inventoryRefresh).pipe(
    switchMap(() => combineLatest({
      stock: this.repository.getIngredientStock(),
      lots: this.repository.getInventoryLots(),
    })),
    shareReplay(1),
  );
  readonly styles$ = this.refresh$.pipe(switchMap(() => this.repository.getStyles()), shareReplay(1));
  readonly equipmentProfiles$ = this.refresh$.pipe(switchMap(() => this.repository.getEquipmentProfiles()), shareReplay(1));
  readonly mashProfiles$ = this.refresh$.pipe(switchMap(() => this.repository.getMashProfiles()), shareReplay(1));
  readonly carbonationProfiles$ = this.refresh$.pipe(switchMap(() => this.repository.getCarbonationProfiles()), shareReplay(1));
  readonly fermentationProfiles$ = this.refresh$.pipe(switchMap(() => this.repository.getFermentationProfiles()), shareReplay(1));

  readonly catalog$ = combineLatest({
    hops: this.hops$,
    malts: this.malts$,
    yeasts: this.yeasts$,
    adjuncts: this.adjuncts$,
    agingIngredients: this.agingIngredients$,
    waterProfiles: this.waterProfiles$,
    salts:this.salts$,
    styles: this.styles$
    ,equipmentProfiles:this.equipmentProfiles$,
    mashProfiles:this.mashProfiles$,
    carbonationProfiles:this.carbonationProfiles$,
    fermentationProfiles:this.fermentationProfiles$,
    inventory:this.inventory$
  }).pipe(map(catalog=>({
    ...catalog,
    hops:this.withStock(catalog.hops,'hops',catalog.inventory),
    malts:this.withStock(catalog.malts,'malts',catalog.inventory),
    yeasts:this.withStock(catalog.yeasts,'yeasts',catalog.inventory),
    adjuncts:this.withStock(catalog.adjuncts,'adjuncts',catalog.inventory),
    agingIngredients:this.withStock(catalog.agingIngredients,'aging',catalog.inventory),
    salts:this.withStock(catalog.salts,'salts',catalog.inventory)
  })));

  readonly dashboard$ = combineLatest({
    hops: this.hops$,
    malts: this.malts$,
    yeasts: this.yeasts$,
    adjuncts: this.adjuncts$,
    agingIngredients: this.agingIngredients$,
    waterProfiles: this.waterProfiles$,
    styles: this.styles$
    ,equipmentProfiles:this.equipmentProfiles$
  }).pipe(
    map((data) => ({
      ...data,
      counts: {
        hops: data.hops.length,
        malts: data.malts.length,
        yeasts: data.yeasts.length,
        adjuncts: data.adjuncts.length,
        agingIngredients: data.agingIngredients.length,
        waterProfiles: data.waterProfiles.length,
        styles: data.styles.length
      }
    }))
  );

  refresh(): void {
    this.refreshSubject.next();
  }

  /** Reloads only what the user owns, not the whole catalogue. */
  refreshInventory(): void {
    this.inventoryRefresh.next();
  }

  private withStock<T extends {id:string}>(items:T[],type:IngredientCatalogType,inventory:{stock:IngredientStock[];lots:InventoryLot[]}):Array<T&{inStock:boolean;lots:InventoryLot[]}>{
    const available=new Set(inventory.stock.filter(item=>item.ingredientType===type&&item.inStock).map(item=>item.ingredientId));
    const lots=new Map<string,InventoryLot[]>();
    for(const lot of inventory.lots){
      if(lot.ingredientType===type)lots.set(lot.ingredientId,[...(lots.get(lot.ingredientId)??[]),lot]);
    }
    return items.map(item=>({...item,inStock:available.has(item.id),lots:lots.get(item.id)??[]}));
  }
}
