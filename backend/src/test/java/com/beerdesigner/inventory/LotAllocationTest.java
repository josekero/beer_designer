package com.beerdesigner.inventory;

import static org.assertj.core.api.Assertions.assertThat;

import com.beerdesigner.inventory.InventoryDemand.Key;
import com.beerdesigner.inventory.InventoryDtos.InventoryLotDto;
import java.math.BigDecimal;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class LotAllocationTest {
  private final UUID first = UUID.randomUUID();
  private final UUID second = UUID.randomUUID();

  @Test
  void takesTheLotsInOrderUntilTheRequestIsCovered() {
    LotAllocation plan = LotAllocation.plan("g", number("4800"), List.of(lot(first, "3000", "g"), lot(second, "25000", "g")));

    assertThat(plan.deducted()).isEqualByComparingTo("4800");
    assertThat(plan.takes()).extracting(LotAllocation.Take::lotId).containsExactly(first, second);
    assertThat(plan.takes().get(1).quantity()).isEqualByComparingTo("1800");
  }

  @Test
  void takesWhatThereIsWhenStockIsShort() {
    LotAllocation plan = LotAllocation.plan("g", number("100"), List.of(lot(first, "30", "g")));

    assertThat(plan.deducted()).isEqualByComparingTo("30");
    assertThat(LotAllocation.plan("g", number("100"), List.of()).takes()).isEmpty();
  }

  @Test
  void convertsGramsIntoSachets() {
    InventoryLotDto sachets = new InventoryLotDto(first, "yeasts", "us-05", number("2"), "ud", number("11.5"), "g", "", null, "", null);

    LotAllocation whole = LotAllocation.plan("g", number("11.5"), List.of(sachets));
    assertThat(whole.takes().getFirst().quantity()).isEqualByComparingTo("1");
    assertThat(whole.deducted()).isEqualByComparingTo("11.5");
    assertThat(LotAllocation.plan("ud", number("2"), List.of(sachets)).takes().getFirst().quantity()).isEqualByComparingTo("2");
  }

  @Test
  void ignoresLotsThatCannotBeCompared() {
    LotAllocation plan = LotAllocation.plan("g", number("10"), List.of(lot(first, "3", "ud"), lot(second, "500", "ml")));

    assertThat(plan.deducted()).isEqualByComparingTo("0");
    assertThat(plan.takes()).isEmpty();
  }

  @Test
  void addsUpRepeatedIngredientsAndNormalizesUnits() {
    Map<Key, BigDecimal> total = InventoryDemand.total(Arrays.asList(
        InventoryDemand.of("hops", "citra", number("30"), "g"),
        InventoryDemand.of("hops", "citra", number("0.05"), "kg"),
        InventoryDemand.of("hops", "citra", number("1"), "paquetes"),
        InventoryDemand.of("adjuncts", "puree", number("1.5"), "l"),
        InventoryDemand.of("hops", null, number("30"), "g"),
        InventoryDemand.of("hops", "citra", number("0"), "g"),
        InventoryDemand.of("hops", "citra", number("3"), "cucharadas")));

    assertThat(total).containsOnlyKeys(
        new Key("hops", "citra", "g"), new Key("hops", "citra", "ud"), new Key("adjuncts", "puree", "ml"));
    assertThat(total.get(new Key("hops", "citra", "g"))).isEqualByComparingTo("80");
    assertThat(total.get(new Key("adjuncts", "puree", "ml"))).isEqualByComparingTo("1500");
  }

  private static InventoryLotDto lot(UUID id, String quantity, String unit) {
    return new InventoryLotDto(id, "malts", "pale", number(quantity), unit, null, null, "", null, "", null);
  }

  private static BigDecimal number(String value) {
    return new BigDecimal(value);
  }
}
