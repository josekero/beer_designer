package com.beerdesigner.inventory;

import com.beerdesigner.auth.UserContext;
import com.beerdesigner.inventory.InventoryDemand.Key;
import com.beerdesigner.inventory.InventoryDtos.InventoryLotDto;
import com.beerdesigner.inventory.InventoryDtos.InventoryUsageDto;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class InventoryService {
  private static final BigDecimal MAX_QUANTITY = new BigDecimal("99999999");
  private static final Map<String, String> CATALOG_TABLES = Map.of(
      "hops", "hops", "malts", "malts", "yeasts", "yeasts",
      "adjuncts", "adjuncts", "salts", "brewing_salts", "aging", "aging_ingredients");
  private static final List<String> UNITS = List.of("g", "ml", "ud");

  private final JdbcTemplate jdbc;

  public InventoryService(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public List<InventoryLotDto> findLots() {
    return jdbc.query("""
        SELECT * FROM inventory_lots WHERE user_id=?
        ORDER BY ingredient_type, ingredient_id, expires_on NULLS LAST, created_at
        """, (rs, row) -> lot(rs), UserContext.userId());
  }

  @Transactional
  public InventoryLotDto createLot(InventoryLotDto lot) {
    validate(lot);
    requireIngredient(lot.ingredientType(), lot.ingredientId());
    UUID id = UUID.randomUUID();
    jdbc.update("""
        INSERT INTO inventory_lots (id, user_id, ingredient_type, ingredient_id, quantity, unit, unit_size,
          unit_size_unit, lot_number, expires_on, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, id, UserContext.userId(), lot.ingredientType(), lot.ingredientId(), lot.quantity(), lot.unit(),
        lot.unitSize(), lot.unitSizeUnit(), text(lot.lotNumber()), lot.expiresOn(), text(lot.notes()));
    refreshAvailability(lot.ingredientType(), lot.ingredientId());
    return findLot(id);
  }

  /** The ingredient and the unit of a lot are fixed, because brew days may have taken stock from it. */
  @Transactional
  public InventoryLotDto updateLot(UUID id, InventoryLotDto changes) {
    InventoryLotDto current = findLot(id);
    InventoryLotDto lot = new InventoryLotDto(id, current.ingredientType(), current.ingredientId(),
        changes.quantity(), current.unit(), current.unitSize(), current.unitSizeUnit(),
        changes.lotNumber(), changes.expiresOn(), changes.notes(), null);
    validate(lot);
    jdbc.update("""
        UPDATE inventory_lots SET quantity=?, lot_number=?, expires_on=?, notes=?, updated_at=now()
        WHERE id=? AND user_id=?
        """, lot.quantity(), text(lot.lotNumber()), lot.expiresOn(), text(lot.notes()), id, UserContext.userId());
    refreshAvailability(lot.ingredientType(), lot.ingredientId());
    return findLot(id);
  }

  @Transactional
  public void deleteLot(UUID id) {
    InventoryLotDto lot = findLot(id);
    jdbc.update("DELETE FROM inventory_lots WHERE id=? AND user_id=?", id, UserContext.userId());
    jdbc.update("UPDATE ingredient_stock SET in_stock=false, updated_at=now() WHERE user_id=? AND ingredient_type=? AND ingredient_id=?",
        UserContext.userId(), lot.ingredientType(), lot.ingredientId());
    refreshAvailability(lot.ingredientType(), lot.ingredientId());
  }

  public List<InventoryUsageDto> findUsage(String brewDayId) {
    return jdbc.query("""
        SELECT ingredient_type, ingredient_id, unit, requested, deducted FROM brew_day_inventory
        WHERE brew_day_id=? ORDER BY ingredient_type, ingredient_id, unit
        """, (rs, row) -> new InventoryUsageDto(rs.getString("ingredient_type"), rs.getString("ingredient_id"),
        rs.getString("unit"), rs.getBigDecimal("requested"), rs.getBigDecimal("deducted")), brewDayId);
  }

  /**
   * Leaves the inventory as the brew day needs it. An empty demand gives everything back. An ingredient whose
   * requested amount did not change is left alone, so editing an old sheet never takes stock bought later.
   */
  @Transactional
  public void syncBrewDay(String brewDayId, Collection<InventoryDemand> demands) {
    Map<Key, BigDecimal> wanted = InventoryDemand.total(demands);
    Map<Key, BigDecimal> previous = new TreeMap<>();
    for (InventoryUsageDto usage : findUsage(brewDayId)) {
      previous.put(new Key(usage.ingredientType(), usage.ingredientId(), usage.unit()), usage.requested());
    }
    TreeSet<Key> keys = new TreeSet<>(previous.keySet());
    keys.addAll(wanted.keySet());
    for (Key key : keys) {
      BigDecimal before = previous.get(key);
      BigDecimal now = wanted.get(key);
      if (before != null && now != null && before.compareTo(now) == 0) continue;
      if (before != null) giveBack(brewDayId, key);
      if (now != null) take(brewDayId, key, now);
      refreshAvailability(key.type(), key.ingredientId());
    }
  }

  private void giveBack(String brewDayId, Key key) {
    Object[] row = {brewDayId, key.type(), key.ingredientId(), key.unit()};
    jdbc.update("""
        UPDATE inventory_lots l SET quantity = l.quantity + taken.quantity, updated_at = now()
        FROM brew_day_inventory_lots taken
        WHERE taken.lot_id = l.id AND taken.brew_day_id=? AND taken.ingredient_type=?
          AND taken.ingredient_id=? AND taken.unit=?
        """, row);
    jdbc.update("""
        DELETE FROM brew_day_inventory WHERE brew_day_id=? AND ingredient_type=? AND ingredient_id=? AND unit=?
        """, row);
  }

  private void take(String brewDayId, Key key, BigDecimal requested) {
    // The lots that expire first are used first.
    List<InventoryLotDto> lots = jdbc.query("""
        SELECT * FROM inventory_lots WHERE user_id=? AND ingredient_type=? AND ingredient_id=? AND quantity > 0
        ORDER BY expires_on NULLS LAST, created_at, id FOR UPDATE
        """, (rs, row) -> lot(rs), UserContext.userId(), key.type(), key.ingredientId());
    LotAllocation allocation = LotAllocation.plan(key.unit(), requested, lots);
    jdbc.update("""
        INSERT INTO brew_day_inventory (brew_day_id, ingredient_type, ingredient_id, unit, requested, deducted)
        VALUES (?, ?, ?, ?, ?, ?)
        """, brewDayId, key.type(), key.ingredientId(), key.unit(), requested, allocation.deducted());
    for (LotAllocation.Take take : allocation.takes()) {
      jdbc.update("UPDATE inventory_lots SET quantity = quantity - ?, updated_at = now() WHERE id=?",
          take.quantity(), take.lotId());
      jdbc.update("""
          INSERT INTO brew_day_inventory_lots (brew_day_id, ingredient_type, ingredient_id, unit, lot_id, quantity)
          VALUES (?, ?, ?, ?, ?, ?)
          """, brewDayId, key.type(), key.ingredientId(), key.unit(), take.lotId(), take.quantity());
    }
  }

  /** Keeps the "in stock" mark in step with the lots. The mark of an ingredient without lots stays manual. */
  private void refreshAvailability(String type, String ingredientId) {
    jdbc.update("""
        INSERT INTO ingredient_stock (user_id, ingredient_type, ingredient_id, in_stock, updated_at)
        SELECT user_id, ingredient_type, ingredient_id, bool_or(quantity > 0), now() FROM inventory_lots
        WHERE user_id=? AND ingredient_type=? AND ingredient_id=?
        GROUP BY user_id, ingredient_type, ingredient_id
        ON CONFLICT (user_id, ingredient_type, ingredient_id) DO UPDATE SET
          in_stock = EXCLUDED.in_stock, updated_at = now()
        """, UserContext.userId(), type, ingredientId);
  }

  private InventoryLotDto findLot(UUID id) {
    return jdbc.query("SELECT * FROM inventory_lots WHERE id=? AND user_id=?", (rs, row) -> lot(rs),
        id, UserContext.userId()).stream().findFirst()
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Lote de inventario no encontrado"));
  }

  private void requireIngredient(String type, String ingredientId) {
    Integer found = jdbc.queryForObject(
        "SELECT count(*) FROM " + CATALOG_TABLES.get(type) + " WHERE id=? AND (owner_id IS NULL OR owner_id=?)",
        Integer.class, ingredientId, UserContext.userId());
    if (found == null || found == 0) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Ingrediente no encontrado");
    }
  }

  private static void validate(InventoryLotDto lot) {
    require(lot.ingredientType() != null && CATALOG_TABLES.containsKey(lot.ingredientType()),
        "Tipo de ingrediente no válido");
    require(lot.ingredientId() != null && !lot.ingredientId().isBlank(), "Falta el ingrediente");
    require(lot.quantity() != null && lot.quantity().signum() >= 0 && lot.quantity().compareTo(MAX_QUANTITY) <= 0,
        "La cantidad no es válida");
    require(lot.unit() != null && UNITS.contains(lot.unit()), "La unidad debe ser g, ml o ud");
    require((lot.unitSize() == null) == (lot.unitSizeUnit() == null), "Indica el contenido por unidad y su medida");
    if (lot.unitSize() != null) {
      require("ud".equals(lot.unit()), "El contenido por unidad solo se usa al contar unidades");
      require(lot.unitSize().signum() > 0 && lot.unitSize().compareTo(new BigDecimal("999999")) <= 0
          && List.of("g", "ml").contains(lot.unitSizeUnit()), "El contenido por unidad no es válido");
    }
  }

  private static void require(boolean valid, String message) {
    if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }

  private static String text(String value) {
    return value == null ? "" : value.trim();
  }

  private static InventoryLotDto lot(ResultSet rs) throws SQLException {
    return new InventoryLotDto(rs.getObject("id", UUID.class), rs.getString("ingredient_type"),
        rs.getString("ingredient_id"), rs.getBigDecimal("quantity"), rs.getString("unit"),
        rs.getBigDecimal("unit_size"), rs.getString("unit_size_unit"), rs.getString("lot_number"),
        rs.getObject("expires_on", LocalDate.class), rs.getString("notes"),
        rs.getObject("updated_at", OffsetDateTime.class));
  }
}
