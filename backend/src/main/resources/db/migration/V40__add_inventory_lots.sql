-- Quantities of the ingredients that each user owns. ingredient_stock keeps the plain "in stock" mark, which
-- follows these lots for the ingredients that have any and stays manual for the rest.
CREATE TABLE inventory_lots (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  ingredient_type TEXT NOT NULL CHECK (ingredient_type IN ('hops', 'malts', 'yeasts', 'adjuncts', 'salts', 'aging')),
  ingredient_id TEXT NOT NULL,
  quantity NUMERIC(12, 3) NOT NULL CHECK (quantity >= 0),
  unit TEXT NOT NULL CHECK (unit IN ('g', 'ml', 'ud')),
  -- Content of one unit, such as the 11.5 g of a yeast sachet. Only for lots counted in units.
  unit_size NUMERIC(10, 3) CHECK (unit_size > 0),
  unit_size_unit TEXT CHECK (unit_size_unit IN ('g', 'ml')),
  lot_number TEXT NOT NULL DEFAULT '',
  expires_on DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((unit_size IS NULL) = (unit_size_unit IS NULL)),
  CHECK (unit = 'ud' OR unit_size IS NULL)
);
CREATE INDEX idx_inventory_lots_ingredient ON inventory_lots(user_id, ingredient_type, ingredient_id);

-- What each brew day asked for and what the inventory could give. Saving the sheet again only moves stock
-- for the ingredients whose requested amount changed.
CREATE TABLE brew_day_inventory (
  brew_day_id TEXT NOT NULL REFERENCES brew_days(id) ON DELETE CASCADE,
  ingredient_type TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('g', 'ml', 'ud')),
  requested NUMERIC(12, 3) NOT NULL,
  deducted NUMERIC(12, 3) NOT NULL,
  PRIMARY KEY (brew_day_id, ingredient_type, ingredient_id, unit)
);

-- Amount taken from each lot, in the unit of the lot, so that it can be given back.
CREATE TABLE brew_day_inventory_lots (
  brew_day_id TEXT NOT NULL,
  ingredient_type TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  unit TEXT NOT NULL,
  lot_id UUID NOT NULL REFERENCES inventory_lots(id) ON DELETE CASCADE,
  quantity NUMERIC(12, 3) NOT NULL,
  PRIMARY KEY (brew_day_id, ingredient_type, ingredient_id, unit, lot_id),
  FOREIGN KEY (brew_day_id, ingredient_type, ingredient_id, unit)
    REFERENCES brew_day_inventory(brew_day_id, ingredient_type, ingredient_id, unit) ON DELETE CASCADE
);
CREATE INDEX idx_brew_day_inventory_lots_lot ON brew_day_inventory_lots(lot_id);

-- The sheet only kept ingredient names. The identifiers link each row to its stock.
ALTER TABLE brew_day_malts ADD COLUMN ingredient_id TEXT;
ALTER TABLE brew_day_hops ADD COLUMN ingredient_id TEXT;
ALTER TABLE brew_day_yeasts ADD COLUMN ingredient_id TEXT;
ALTER TABLE brew_day_additions ADD COLUMN ingredient_type TEXT, ADD COLUMN ingredient_id TEXT;
ALTER TABLE brew_day_tasks
  ADD COLUMN ingredient_type TEXT, ADD COLUMN ingredient_id TEXT,
  ADD COLUMN amount NUMERIC(12, 3), ADD COLUMN unit TEXT;
