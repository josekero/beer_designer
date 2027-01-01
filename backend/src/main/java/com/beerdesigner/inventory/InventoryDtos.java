package com.beerdesigner.inventory;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

public final class InventoryDtos {
  private InventoryDtos() {}

  /** Stock of one purchase. {@code unitSize} is the content of a unit when {@code unit} is "ud". */
  public record InventoryLotDto(
      UUID id,
      String ingredientType,
      String ingredientId,
      BigDecimal quantity,
      String unit,
      BigDecimal unitSize,
      String unitSizeUnit,
      String lotNumber,
      LocalDate expiresOn,
      String notes,
      OffsetDateTime updatedAt
  ) {}

  /** Amount of an ingredient that a brew day asked for, and the part that the inventory could give. */
  public record InventoryUsageDto(
      String ingredientType, String ingredientId, String unit, BigDecimal requested, BigDecimal deducted) {}
}
