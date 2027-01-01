//------------------------------------------------
//
// Jose Antonio Quero, @ 10 July 2026
// Latest Revision: 10 July 2026
//
//------------------------------------------------

import { HttpClient, HttpEvent } from '@angular/common/http';
import { Injectable, effect, inject } from '@angular/core';
import { Observable, forkJoin, map, of, shareReplay, switchMap, tap } from 'rxjs';
import { Adjunct, AdminRecipe, AdminSummary, AdminUser, AgingIngredient, BjcpStyle, BrewDay, Brewery, BrewingSalt, BrewTimerConfiguration, BrewTimerPreference, CarbonationProfile, CommunityCopyResult, CommunityRecipeDetail, CommunityRecipePage, CommunityView, EquipmentProfile, FermentationProfile, Hop, IngredientCatalogType, IngredientStock, InventoryLot, Malt, MashProfile, Recipe, RecipeEngagement, RecipeFolder, RecipeImage, WaterProfile, Yeast } from '../../models/brewing.models';
import { AuthService } from './auth.service';

const API_BASE_URL = '/api';

type RecipeSummaryDto = Pick<Recipe, 'id' | 'name' | 'brewer' | 'untappdUrl' | 'equipmentProfileId' | 'mashProfileId' | 'carbonationProfileId' | 'fermentationProfileId' | 'glasswareId' | 'styleId' | 'batchVolumeL' | 'efficiencyPercent' | 'yeastId' | 'waterProfileId' | 'notes' | 'version' | 'updatedAt' | 'image'>;

@Injectable({ providedIn: 'root' })
export class ApiRepositoryService {
  private readonly http = inject(HttpClient);
  private readonly cache = new Map<string, Observable<unknown>>();
  private readonly auth = inject(AuthService);

  constructor() {
    effect(() => {
      this.auth.user()?.id;
      this.cache.clear();
    });
  }

  getHops(): Observable<Hop[]> {
    return this.cached('hops', this.http.get<Hop[]>(`${API_BASE_URL}/catalog/hops`));
  }

  getMalts(): Observable<Malt[]> {
    return this.cached('malts', this.http.get<Malt[]>(`${API_BASE_URL}/catalog/malts`));
  }

  getYeasts(): Observable<Yeast[]> {
    return this.cached('yeasts', this.http.get<Yeast[]>(`${API_BASE_URL}/catalog/yeasts`));
  }

  getAdjuncts(): Observable<Adjunct[]> {
    return this.cached('adjuncts', this.http.get<Adjunct[]>(`${API_BASE_URL}/catalog/adjuncts`));
  }

  getAgingIngredients(): Observable<AgingIngredient[]> {
    return this.cached('aging', this.http.get<AgingIngredient[]>(`${API_BASE_URL}/catalog/aging`));
  }

  getWaterProfiles(): Observable<WaterProfile[]> {
    return this.cached('waterProfiles', this.http.get<WaterProfile[]>(`${API_BASE_URL}/catalog/water-profiles`));
  }
  getSalts():Observable<BrewingSalt[]>{return this.cached('salts',this.http.get<BrewingSalt[]>(`${API_BASE_URL}/catalog/salts`));}
  saveSalt(salt:BrewingSalt):Observable<BrewingSalt>{return this.http.put<BrewingSalt>(`${API_BASE_URL}/catalog/salts/${salt.id}`,salt).pipe(tap(()=>this.cache.clear()));}

  getStyles(): Observable<BjcpStyle[]> {
    return this.cached('styles', this.http.get<BjcpStyle[]>(`${API_BASE_URL}/catalog/bjcp-styles`));
  }

  getEquipmentProfiles(): Observable<EquipmentProfile[]> {
    return this.cached('equipmentProfiles', this.http.get<EquipmentProfile[]>(`${API_BASE_URL}/equipment-profiles`));
  }
  getMashProfiles():Observable<MashProfile[]>{return this.http.get<MashProfile[]>(`${API_BASE_URL}/profiles/mash`);}
  getCarbonationProfiles():Observable<CarbonationProfile[]>{return this.http.get<CarbonationProfile[]>(`${API_BASE_URL}/profiles/carbonation`);}
  getFermentationProfiles():Observable<FermentationProfile[]>{return this.http.get<FermentationProfile[]>(`${API_BASE_URL}/profiles/fermentation`);}
  saveEquipmentProfile(p:EquipmentProfile){return this.http.put<EquipmentProfile>(`${API_BASE_URL}/equipment-profiles/${p.id}`,p).pipe(tap(()=>this.cache.clear()));}
  saveMashProfile(p:MashProfile){return this.http.put<MashProfile>(`${API_BASE_URL}/profiles/mash/${p.id}`,p);}
  saveCarbonationProfile(p:CarbonationProfile){return this.http.put<CarbonationProfile>(`${API_BASE_URL}/profiles/carbonation/${p.id}`,p);}
  saveFermentationProfile(p:FermentationProfile){return this.http.put<FermentationProfile>(`${API_BASE_URL}/profiles/fermentation/${p.id}`,p);}
  deleteProfile(type:'equipment'|'mash'|'carbonation'|'fermentation',id:string){const path=type==='equipment'?'equipment-profiles':`profiles/${type}`;return this.http.delete<void>(`${API_BASE_URL}/${path}/${id}`).pipe(tap(()=>this.cache.clear()));}

  getRecipes(): Observable<Recipe[]> {
    return this.http.get<RecipeSummaryDto[]>(`${API_BASE_URL}/recipes`).pipe(
      switchMap((summaries) => summaries.length
        ? forkJoin(summaries.map((recipe) => this.getRecipe(recipe.id)))
        : of([])
      ),
      map((recipes) => recipes.filter((recipe): recipe is Recipe => Boolean(recipe)))
    );
  }

  getRecipe(id: string): Observable<Recipe> {
    return this.http.get<Recipe>(`${API_BASE_URL}/recipes/${id}`);
  }

  saveHop(hop: Hop): Observable<Hop> {
    return this.http.put<Hop>(`${API_BASE_URL}/catalog/hops/${hop.id}`, hop).pipe(tap(() => this.cache.clear()));
  }

  saveMalt(malt: Malt): Observable<Malt> {
    return this.http.put<Malt>(`${API_BASE_URL}/catalog/malts/${malt.id}`, malt).pipe(tap(() => this.cache.clear()));
  }

  saveYeast(yeast: Yeast): Observable<Yeast> {
    return this.http.put<Yeast>(`${API_BASE_URL}/catalog/yeasts/${yeast.id}`, yeast).pipe(tap(() => this.cache.clear()));
  }

  saveAdjunct(adjunct: Adjunct): Observable<Adjunct> {
    return this.http.put<Adjunct>(`${API_BASE_URL}/catalog/adjuncts/${adjunct.id}`, adjunct).pipe(tap(() => this.cache.clear()));
  }

  saveAgingIngredient(agingIngredient: AgingIngredient): Observable<AgingIngredient> {
    return this.http.put<AgingIngredient>(`${API_BASE_URL}/catalog/aging/${agingIngredient.id}`, agingIngredient).pipe(tap(() => this.cache.clear()));
  }

  importHopsXml(xml: string): Observable<{ type: string; imported: number }> {
    return this.importXml('hops', xml);
  }

  importMaltsXml(xml: string): Observable<{ type: string; imported: number }> {
    return this.importXml('malts', xml);
  }

  importYeastsXml(xml: string): Observable<{ type: string; imported: number }> {
    return this.importXml('yeasts', xml);
  }

  importAdjunctsXml(xml: string): Observable<{ type: string; imported: number }> {
    return this.importXml('adjuncts', xml);
  }

  importAgingIngredientsXml(xml: string): Observable<{ type: string; imported: number }> {
    return this.importXml('aging', xml);
  }

  saveRecipe(recipe: Recipe): Observable<Recipe> {
    const request$ = this.http.put<Recipe>(`${API_BASE_URL}/recipes/${recipe.id}`, recipe);
    return request$.pipe(tap(() => this.cache.clear()));
  }

  uploadRecipeImage(recipeId: string, file: File): Observable<HttpEvent<RecipeImage>> {
    const data = new FormData();
    data.append('file', file);
    return this.http.post<RecipeImage>(`${API_BASE_URL}/recipes/${recipeId}/image`, data, {
      observe: 'events',
      reportProgress: true
    });
  }

  deleteRecipe(recipeId: string): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/recipes/${recipeId}`);
  }

  getRecipeFolders():Observable<RecipeFolder[]>{return this.http.get<RecipeFolder[]>(`${API_BASE_URL}/recipe-folders`);}
  createRecipeFolder(name:string):Observable<RecipeFolder>{return this.http.post<RecipeFolder>(`${API_BASE_URL}/recipe-folders`,{name});}
  renameRecipeFolder(id:string,name:string):Observable<void>{return this.http.put<void>(`${API_BASE_URL}/recipe-folders/${id}`,{name});}
  deleteRecipeFolder(id:string):Observable<void>{return this.http.delete<void>(`${API_BASE_URL}/recipe-folders/${id}`);}
  saveRecipeFolderLayout(folders:RecipeFolder[]):Observable<void>{return this.http.put<void>(`${API_BASE_URL}/recipe-folders/layout`,{folderIds:folders.map(f=>f.id),folders:folders.map(f=>({id:f.id,recipeIds:f.recipeIds}))});}

  getBrewDays(from: string, to: string): Observable<BrewDay[]> {
    return this.http.get<BrewDay[]>(`${API_BASE_URL}/brew-days`, { params: { from, to } });
  }

  saveBrewDay(brewDay: BrewDay): Observable<BrewDay> {
    return this.http.put<BrewDay>(`${API_BASE_URL}/brew-days/${brewDay.id}`, brewDay);
  }

  deleteBrewDay(id:string):Observable<void>{return this.http.delete<void>(`${API_BASE_URL}/brew-days/${id}`);}

  getBrewTimerConfiguration():Observable<BrewTimerConfiguration>{return this.http.get<BrewTimerConfiguration>(`${API_BASE_URL}/timers`);}
  saveBrewTimerConfiguration(timers:BrewTimerPreference[]):Observable<BrewTimerConfiguration>{return this.http.put<BrewTimerConfiguration>(`${API_BASE_URL}/timers`,timers);}

  getBreweries():Observable<Brewery[]>{return this.http.get<Brewery[]>(`${API_BASE_URL}/breweries`);}
  saveBrewery(brewery:Brewery):Observable<Brewery>{return this.http.put<Brewery>(`${API_BASE_URL}/breweries/${brewery.id}`,brewery);}
  deleteBrewery(id:string):Observable<void>{return this.http.delete<void>(`${API_BASE_URL}/breweries/${id}`);}
  uploadBreweryLogo(id:string,file:File):Observable<HttpEvent<Brewery>>{const data=new FormData();data.append('file',file);return this.http.post<Brewery>(`${API_BASE_URL}/breweries/${id}/logo`,data,{observe:'events',reportProgress:true});}

  getIngredientStock():Observable<IngredientStock[]>{return this.http.get<IngredientStock[]>(`${API_BASE_URL}/catalog/stock`);}
  setIngredientStock(type:IngredientCatalogType,id:string,inStock:boolean):Observable<IngredientStock>{return this.http.put<IngredientStock>(`${API_BASE_URL}/catalog/stock/${type}/${id}`,{ingredientType:type,ingredientId:id,inStock});}
  getInventoryLots(): Observable<InventoryLot[]> {
    return this.http.get<InventoryLot[]>(`${API_BASE_URL}/inventory/lots`);
  }
  createInventoryLot(lot: Omit<InventoryLot, 'id'>): Observable<InventoryLot> {
    return this.http.post<InventoryLot>(`${API_BASE_URL}/inventory/lots`, lot);
  }
  updateInventoryLot(lot: InventoryLot): Observable<InventoryLot> {
    return this.http.put<InventoryLot>(`${API_BASE_URL}/inventory/lots/${lot.id}`, lot);
  }
  deleteInventoryLot(id: string): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/inventory/lots/${id}`);
  }
  deleteIngredient(type:IngredientCatalogType,id:string):Observable<void>{return this.http.delete<void>(`${API_BASE_URL}/catalog/${type}/${encodeURIComponent(id)}`).pipe(tap(()=>this.cache.clear()));}

  getAdminSummary():Observable<AdminSummary>{return this.http.get<AdminSummary>(`${API_BASE_URL}/admin/summary`);}
  getAdminUsers():Observable<AdminUser[]>{return this.http.get<AdminUser[]>(`${API_BASE_URL}/admin/users`);}
  setUserAccess(id:string,role:'USER'|'ADMIN',enabled:boolean):Observable<void>{return this.http.put<void>(`${API_BASE_URL}/admin/users/${id}/access`,{role,enabled});}
  getCommunity():Observable<CommunityView>{return this.http.get<CommunityView>(`${API_BASE_URL}/community`);}
  getCommunityRecipes(kind:'community'|'templates',query:string,sort:'recent'|'popular'|'copied'|'name',page:number,size=9):Observable<CommunityRecipePage>{return this.http.get<CommunityRecipePage>(`${API_BASE_URL}/community/recipes`,{params:{kind,query,sort,page,size}});}
  getCommunityRecipe(id:string):Observable<CommunityRecipeDetail>{return this.http.get<CommunityRecipeDetail>(`${API_BASE_URL}/community/recipes/${encodeURIComponent(id)}`);}
  likeCommunityRecipe(id:string,liked:boolean):Observable<RecipeEngagement>{return this.http.put<RecipeEngagement>(`${API_BASE_URL}/community/recipes/${encodeURIComponent(id)}/like`,{liked});}
  setRecipeVisibility(id:string,publicRecipe:boolean):Observable<void>{return this.http.put<void>(`${API_BASE_URL}/community/recipes/${id}/visibility`,{publicRecipe});}
  copyCommunityRecipe(id:string):Observable<CommunityCopyResult>{return this.http.post<CommunityCopyResult>(`${API_BASE_URL}/community/recipes/${encodeURIComponent(id)}/copy`,{});}
  setIngredientVisibility(type:IngredientCatalogType,id:string,publicIngredient:boolean):Observable<void>{return this.http.put<void>(`${API_BASE_URL}/community/ingredients/${type}/${encodeURIComponent(id)}/visibility`,{publicIngredient});}
  copyCommunityIngredient(type:IngredientCatalogType,id:string):Observable<{id:string}>{return this.http.post<{id:string}>(`${API_BASE_URL}/community/ingredients/${type}/${encodeURIComponent(id)}/copy`,{});}
  getAdminRecipes():Observable<AdminRecipe[]>{return this.http.get<AdminRecipe[]>(`${API_BASE_URL}/admin/recipes`);}
  setAdminRecipeSharing(id:string,publicRecipe:boolean,template:boolean):Observable<void>{return this.http.put<void>(`${API_BASE_URL}/admin/recipes/${id}/sharing`,{publicRecipe,template});}

  private importXml(type: 'hops' | 'malts' | 'yeasts' | 'adjuncts' | 'aging', xml: string): Observable<{ type: string; imported: number }> {
    return this.http.post<{ type: string; imported: number }>(`${API_BASE_URL}/catalog/${type}/import-xml`, xml, {
      headers: { 'Content-Type': 'application/xml' }
    }).pipe(tap(() => this.cache.clear()));
  }

  private cached<T>(key: string, request$: Observable<T>): Observable<T> {
    if (!this.cache.has(key)) {
      this.cache.set(key, request$.pipe(shareReplay(1)));
    }

    return this.cache.get(key) as Observable<T>;
  }
}
