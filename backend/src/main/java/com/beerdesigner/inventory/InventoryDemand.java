package com.beerdesigner.inventory;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Collection;
import java.util.Comparator;
import java.util.Map;
import java.util.TreeMap;

/** Amount of an ingredient needed by a brew day, in one of the units that the inventory stores: g, ml or ud. */
public record InventoryDemand(Key key, BigDecimal amount) {
  static final int DECIMALS = 3;

  public record Key(String type, String ingredientId, String unit) implements Comparable<Key> {
    private static final Comparator<Key> ORDER =
        Comparator.comparing(Key::type).thenComparing(Key::ingredientId).thenComparing(Key::unit);

    @Override public int compareTo(Key other) { return ORDER.compare(this, other); }
  }

  /** Null when the row is not linked to the catalogue, has no amount, or uses a unit that cannot be stored. */
  public static InventoryDemand of(String type, String ingredientId, BigDecimal amount, String unit) {
    if (type == null || ingredientId == null || ingredientId.isBlank()) return null;
    if (amount == null || amount.signum() <= 0) return null;
    return switch (unit == null ? "" : unit) {
      case "kg" -> create(type, ingredientId, "g", amount.movePointRight(3));
      case "g" -> create(type, ingredientId, "g", amount);
      case "l" -> create(type, ingredientId, "ml", amount.movePointRight(3));
      case "ml" -> create(type, ingredientId, "ml", amount);
      case "paquetes", "ud" -> create(type, ingredientId, "ud", amount);
      default -> null;
    };
  }

  private static InventoryDemand create(String type, String ingredientId, String unit, BigDecimal amount) {
    return new InventoryDemand(
        new Key(type, ingredientId, unit), amount.setScale(DECIMALS, RoundingMode.HALF_UP));
  }

  /** Sorted, so that concurrent brew days lock the lots in the same order. */
  static Map<Key, BigDecimal> total(Collection<InventoryDemand> demands) {
    Map<Key, BigDecimal> totals = new TreeMap<>();
    for (InventoryDemand demand : demands) {
      if (demand != null) totals.merge(demand.key(), demand.amount(), BigDecimal::add);
    }
    return totals;
  }
}
