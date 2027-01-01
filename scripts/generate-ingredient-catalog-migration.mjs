// Builds the V39 migration with commercial malts, hops and dry yeasts from the researched data in
// scripts/data/ingredients. The data keeps the published figures, their units and their source URL.
//
//   node scripts/generate-ingredient-catalog-migration.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'scripts/data/ingredients');
const output = join(
  root,
  'backend/src/main/resources/db/migration/V39__add_commercial_ingredients.sql',
);

// Products the original seed already contains. Recipes depend on those rows, so they stay untouched.
const ALREADY_SEEDED = new Set([
  'yakima-chief-hops-cascade',
  'yakima-chief-hops-centennial',
  'yakima-chief-hops-citra',
  'yakima-chief-hops-cryo-mosaic',
  'fermentis-safale-us-05',
  'fermentis-saflager-w-34-70',
  'lallemand-lalbrew-voss-kveik',
]);

// Only used when the maltster publishes no figure. The description then says that it is an estimate.
const MALT_DEFAULTS = {
  base: { potential: 1.037, max: 100 },
  'base especial': { potential: 1.036, max: 60 },
  trigo: { potential: 1.038, max: 60 },
  centeno: { potential: 1.037, max: 40 },
  avena: { potential: 1.033, max: 20 },
  cristal: { potential: 1.034, max: 20 },
  especial: { potential: 1.035, max: 20 },
  tostada: { potential: 1.03, max: 10 },
  ahumada: { potential: 1.037, max: 50 },
  acidificada: { potential: 1.035, max: 5 },
  // Flaked and raw grain is not kilned. Maltsters that publish its colour give at most 3-9 EBC.
  copos: { potential: 1.034, max: 20, lovibond: 1.7 },
  crudo: { potential: 1.034, max: 20, lovibond: 1.7 },
};
const HOP_USES = {
  amargor: ['hervido'],
  dual: ['hervido', 'whirlpool', 'dry hop'],
  aroma: ['whirlpool', 'dry hop'],
};
const YEAST_DEFAULT_TOLERANCE = { ale: 10, lager: 9, kveik: 12, sour: 9 };

const problems = [];
const seen = new Set();

const load = (prefix) =>
  readdirSync(dataDir)
    .filter((file) => file.startsWith(prefix) && file.endsWith('.json'))
    .sort()
    .flatMap((file) => JSON.parse(readFileSync(join(dataDir, file), 'utf8')));

const slug = (value) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f®™©]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const clean = (value) => value.replace(/[®™©]/g, '').replace(/\s+/g, ' ').trim();
const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const middle = (min, max) => {
  const values = [number(min), number(max)].filter((value) => value !== null);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
};
const round = (value, decimals) => (value === null ? null : Number(value.toFixed(decimals)));
const range = (min, max, unit) => {
  const [low, high] = [number(min), number(max)];
  if (low === null && high === null) return null;
  if (high === null) return `≥ ${low}${unit}`;
  if (low === null) return `≤ ${high}${unit}`;
  return low === high ? `${low}${unit}` : `${low}-${high}${unit}`;
};
const text = (value) =>
  value === null || value === undefined ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`;
const list = (values) => `ARRAY[${values.map(text).join(', ')}]::text[]`;
const sentence = (...parts) =>
  parts
    .filter(Boolean)
    .map((part) => `${part.trim().replace(/\.$/, '')}.`)
    .join(' ');
const within = (name, field, value, min, max) => {
  if (value === null || value < min || value > max)
    problems.push(`${name}: ${field} fuera de rango (${value})`);
};

function identify(item) {
  const id = slug(`${item.brand} ${clean(item.name)}`);
  if (ALREADY_SEEDED.has(id)) return null;
  if (seen.has(id)) problems.push(`${id}: duplicado`);
  if (!/^https?:\/\//.test(item.source ?? '')) problems.push(`${id}: sin fuente`);
  seen.add(id);
  return id;
}

function maltRow(malt) {
  const id = identify(malt);
  if (!id) return null;
  const defaults = MALT_DEFAULTS[malt.kind];
  if (!defaults) return problems.push(`${id}: tipo desconocido ${malt.kind}`) && null;
  const ebc = middle(malt.ebc_min, malt.ebc_max);
  // Recipe colour is computed from MCU, which expects Lovibond. EBC (malt) = 2.65 * L - 1.2.
  const published =
    middle(malt.lovibond_min, malt.lovibond_max) ?? (ebc === null ? null : (ebc + 1.2) / 2.65);
  const lovibond = published ?? defaults.lovibond ?? null;
  const extract = middle(malt.extract_dry_min_pct, malt.extract_dry_max_pct);
  // Sucrose gives 46.21 points per pound and gallon; the dry-basis extract is a fraction of it.
  const potential = extract === null ? defaults.potential : 1 + (extract / 100) * 0.04621;
  const kolbach = middle(malt.diastatic_wk_min, malt.diastatic_wk_max);
  const lintner =
    number(malt.diastatic_lintner) ?? (kolbach === null ? null : (kolbach + 16) / 3.5);
  within(id, 'color', lovibond, 0.5, 700);
  within(id, 'potencial', potential, 1.02, 1.042);
  const estimates = [
    published === null && 'color',
    extract === null && 'potencial',
    number(malt.max_usage_pct) === null && malt.kind !== 'base' && '% máximo',
  ].filter(Boolean);
  return [
    text(id),
    text(clean(malt.name)),
    text(malt.brand),
    text(malt.kind),
    potential.toFixed(3),
    round(lovibond, 1),
    round(lintner, 0) ?? 'NULL',
    number(malt.max_usage_pct) ?? defaults.max,
    text(
      sentence(
        malt.description_es,
        ebc !== null && `Color ${range(malt.ebc_min, malt.ebc_max, ' EBC')}`,
        estimates.length &&
          `Valor orientativo, no publicado por el fabricante: ${estimates.join(', ')}`,
      ),
    ),
    text(malt.brand),
    text(malt.product_url || malt.source),
  ];
}

function hopRow(hop) {
  const id = identify({
    ...hop,
    name: hop.format === 'cryo' && !/cryo|cgx/i.test(hop.name) ? `${hop.name} Cryo` : hop.name,
  });
  if (!id) return null;
  const alpha = middle(hop.alpha_min, hop.alpha_max);
  const beta = middle(hop.beta_min, hop.beta_max);
  within(id, 'alfa ácidos', alpha, 1, 35);
  if (!HOP_USES[hop.purpose]) problems.push(`${id}: uso desconocido ${hop.purpose}`);
  return [
    text(id),
    text(clean(hop.name)),
    text(hop.brand),
    text(hop.country_es),
    round(alpha, 1),
    round(beta, 1) ?? 'NULL',
    text(hop.format),
    list(HOP_USES[hop.purpose] ?? []),
    list(hop.aromas_es),
    text(
      sentence(
        hop.description_es,
        `Alfa ácidos ${range(hop.alpha_min, hop.alpha_max, ' %')}; usa el valor de tu lote`,
        hop.shop_only && 'Cifras de distribuidor, no del fabricante',
        hop.lot_figures && 'Cifras de los lotes a la venta, no de la variedad',
        range(hop.total_oil_min, hop.total_oil_max, '') &&
          `Aceites ${range(hop.total_oil_min, hop.total_oil_max, ' ml/100 g')}`,
      ),
    ),
    text(hop.brand),
    text(hop.product_url || hop.source),
  ];
}

function flocculation(raw) {
  const value = (raw ?? '').toLowerCase();
  if (!value) return null;
  const score = /^(\d)\/5$/.exec(value);
  if (score) return ['baja', 'baja', 'media', 'alta', 'alta'][score[1] - 1];
  if (/medium|media|moderate/.test(value)) return 'media';
  if (/high|alta|fast|\+/.test(value)) return 'alta';
  if (/low|baja|slow|non|powder|^-$|poor/.test(value)) return 'baja';
  problems.push(`floculación desconocida: ${raw}`);
  return null;
}

function yeastRow(yeast) {
  const id = identify(yeast);
  if (!id) return null;
  within(id, 'atenuación', number(yeast.attenuation_min), 5, 100);
  within(id, 'atenuación máx', number(yeast.attenuation_max), 5, 105);
  within(id, 'temperatura', number(yeast.temp_min_c), 2, 45);
  within(id, 'temperatura máx', number(yeast.temp_max_c), 5, 48);
  const settling = flocculation(yeast.flocculation_raw);
  const tolerance = number(yeast.alcohol_tolerance_pct);
  const estimates = [
    settling === null && 'floculación',
    tolerance === null && 'tolerancia al alcohol',
  ].filter(Boolean);
  return [
    text(id),
    text(clean(yeast.name)),
    text(yeast.brand),
    text(yeast.brand),
    text(yeast.kind),
    yeast.attenuation_min,
    yeast.attenuation_max,
    yeast.temp_min_c,
    yeast.temp_max_c,
    text(settling ?? 'media'),
    tolerance ?? YEAST_DEFAULT_TOLERANCE[yeast.kind],
    text(
      sentence(
        yeast.sensory_es,
        'Formato seco',
        number(yeast.alcohol_tolerance_min_pct) !== null &&
          `Tolerancia al alcohol ${range(yeast.alcohol_tolerance_min_pct, tolerance, ' %')}`,
        yeast.shop_only && 'Cifras de distribuidor, no del fabricante',
        estimates.length &&
          `Valor orientativo, no publicado por el fabricante: ${estimates.join(', ')}`,
      ),
    ),
    text(yeast.brand),
    text(yeast.product_url || yeast.source),
  ];
}

const insert = (table, columns, rows) =>
  `INSERT INTO ${table} (${columns}) VALUES\n${rows.map((row) => `  (${row.join(', ')})`).join(',\n')}\nON CONFLICT (id) DO NOTHING;\n`;

const malts = load('malts').map(maltRow).filter(Array.isArray);
const hops = load('hops').map(hopRow).filter(Array.isArray);
const yeasts = load('yeasts').map(yeastRow).filter(Array.isArray);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

writeFileSync(
  output,
  [
    '-- Generated by scripts/generate-ingredient-catalog-migration.mjs from scripts/data/ingredients. Do not edit.',
    '-- Every figure comes from the source URL recorded in that data. Existing ingredients are not modified.\n',
    insert(
      'malts',
      'id, name, brand, type, potential, color_srm, diastatic_power, max_recommended_percent, description, distributor_name, distributor_url',
      malts,
    ),
    insert(
      'hops',
      'id, name, brand, country, alpha_acids, beta_acids, format, recommended_use, aromas, description, distributor_name, distributor_url',
      hops,
    ),
    insert(
      'yeasts',
      'id, name, brand, laboratory, type, attenuation_min, attenuation_max, temperature_min, temperature_max, flocculation, alcohol_tolerance, sensory_profile, distributor_name, distributor_url',
      yeasts,
    ),
  ].join('\n'),
);
console.log(`${malts.length} maltas, ${hops.length} lúpulos, ${yeasts.length} levaduras`);
