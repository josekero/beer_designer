package com.beerdesigner.inventory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.beerdesigner.TestSecurity;
import com.beerdesigner.inventory.InventoryDtos.InventoryLotDto;
import com.beerdesigner.inventory.InventoryDtos.InventoryUsageDto;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

class InventoryServiceTest {
  private static final UUID LOT = UUID.randomUUID();
  private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
  private final InventoryService service = new InventoryService(jdbc);

  @BeforeEach void authenticate() {
    TestSecurity.asUser();
    when(jdbc.queryForObject(anyString(), any(Class.class), any(Object[].class))).thenReturn(1);
    stub("FROM inventory_lots", List.of(lot("5000", "g", null, null)));
  }
  @AfterEach void clearAuthentication() { TestSecurity.clear(); }

  @Test
  void createsUpdatesAndDeletesLots() {
    assertThat(service.findLots()).hasSize(1);
    assertThat(service.createLot(lot("5000", "g", null, null)).id()).isEqualTo(LOT);
    assertThat(service.updateLot(LOT, lot("4000", "ml", null, null)).unit()).isEqualTo("g");
    service.deleteLot(LOT);

    verify(jdbc).update("DELETE FROM inventory_lots WHERE id=? AND user_id=?", LOT, TestSecurity.USER_ID);
    verify(jdbc, times(3)).update(contains("INSERT INTO ingredient_stock"), any(Object[].class));
  }

  @Test
  void rejectsInvalidLots() {
    List<InventoryLotDto> invalid = List.of(
        lot("-1", "g", null, null), lot(null, "g", null, null), lot("1", "kg", null, null), lot("1", "ud", "11.5", null),
        lot("1", "g", "11.5", "g"), lot("1", "ud", "0", "g"), lot("1", "ud", "2", "ud"),
        new InventoryLotDto(null, "users", "x", BigDecimal.ONE, "g", null, null, "", null, "", null),
        new InventoryLotDto(null, "malts", " ", BigDecimal.ONE, "g", null, null, "", null, "", null));
    for (InventoryLotDto lot : invalid) {
      assertThatThrownBy(() -> service.createLot(lot)).isInstanceOf(ResponseStatusException.class)
          .hasMessageContaining("400 BAD_REQUEST");
    }
    verify(jdbc, never()).update(anyString(), any(Object[].class));
  }

  @Test
  void hidesIngredientsAndLotsOfOtherUsers() {
    when(jdbc.queryForObject(anyString(), any(Class.class), any(Object[].class))).thenReturn(0);
    assertThatThrownBy(() -> service.createLot(lot("1", "g", null, null))).hasMessageContaining("404 NOT_FOUND");
    stub("FROM inventory_lots", List.of());
    assertThatThrownBy(() -> service.deleteLot(LOT)).hasMessageContaining("404 NOT_FOUND");
  }

  @Test
  void takesStockForANewDemandAndLeavesUnchangedOnesAlone() {
    stub("FROM brew_day_inventory", List.of());
    service.syncBrewDay("brew-1", List.of(InventoryDemand.of("malts", "pale", new BigDecimal("4.8"), "kg")));
    verify(jdbc).update("UPDATE inventory_lots SET quantity = quantity - ?, updated_at = now() WHERE id=?",
        new BigDecimal("4800.000"), LOT);

    stub("FROM brew_day_inventory", List.of(usage("4800")));
    service.syncBrewDay("brew-1", List.of(InventoryDemand.of("malts", "pale", new BigDecimal("4.800"), "kg")));
    verify(jdbc, times(1)).update(contains("quantity = quantity - ?"), any(Object[].class));
    verify(jdbc, never()).update(contains("l.quantity + taken.quantity"), any(Object[].class));
  }

  @Test
  void givesStockBackWhenTheDemandDisappears() {
    stub("FROM brew_day_inventory", List.of(usage("4800")));
    service.syncBrewDay("brew-1", List.of());

    verify(jdbc).update(contains("l.quantity + taken.quantity"), any(Object[].class));
    verify(jdbc).update(contains("DELETE FROM brew_day_inventory"), any(Object[].class));
    verify(jdbc, never()).update(contains("quantity = quantity - ?"), any(Object[].class));
  }

  private void stub(String table, List<?> rows) {
    when(jdbc.query(contains(table), any(RowMapper.class), any(Object[].class))).thenReturn(rows);
  }

  private static InventoryUsageDto usage(String requested) {
    return new InventoryUsageDto("malts", "pale", "g", new BigDecimal(requested), new BigDecimal(requested));
  }

  private static InventoryLotDto lot(String quantity, String unit, String unitSize, String unitSizeUnit) {
    return new InventoryLotDto(LOT, "malts", "pale", quantity == null ? null : new BigDecimal(quantity), unit,
        unitSize == null ? null : new BigDecimal(unitSize), unitSizeUnit, "", null, "", null);
  }
}
