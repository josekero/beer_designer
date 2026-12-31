package com.beerdesigner.inventory;

import com.beerdesigner.inventory.InventoryDtos.InventoryLotDto;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** Decides how much to take from each lot. It takes what there is and never fails for lack of stock. */
record LotAllocation(BigDecimal deducted, List<Take> takes) {
  /** Quantity in the unit of the lot. */
  record Take(UUID lotId, BigDecimal quantity) {}

  static LotAllocation plan(String unit, BigDecimal requested, List<InventoryLotDto> lots) {
    BigDecimal remaining = requested;
    List<Take> takes = new ArrayList<>();
    for (InventoryLotDto lot : lots) {
      if (remaining.signum() <= 0) break;
      BigDecimal perLotUnit = unitsPerLotUnit(unit, lot);
      if (perLotUnit == null || lot.quantity().signum() <= 0) continue;
      BigDecimal available = lot.quantity().multiply(perLotUnit);
      if (available.compareTo(remaining) <= 0) {
        takes.add(new Take(lot.id(), lot.quantity()));
        remaining = remaining.subtract(available);
      } else {
        BigDecimal quantity = remaining
            .divide(perLotUnit, InventoryDemand.DECIMALS, RoundingMode.HALF_UP)
            .min(lot.quantity());
        if (quantity.signum() > 0) takes.add(new Take(lot.id(), quantity));
        remaining = BigDecimal.ZERO;
      }
    }
    BigDecimal deducted = requested.subtract(remaining).setScale(InventoryDemand.DECIMALS, RoundingMode.HALF_UP);
    return new LotAllocation(deducted, takes);
  }

  /** How much of {@code unit} one unit of the lot holds, or null when they cannot be compared. */
  private static BigDecimal unitsPerLotUnit(String unit, InventoryLotDto lot) {
    if (unit.equals(lot.unit())) return BigDecimal.ONE;
    if ("ud".equals(lot.unit()) && unit.equals(lot.unitSizeUnit())) return lot.unitSize();
    return null;
  }
}
