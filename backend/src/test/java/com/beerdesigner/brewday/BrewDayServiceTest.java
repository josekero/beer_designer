package com.beerdesigner.brewday;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.beerdesigner.brewday.BrewDayDtos.*;
import com.beerdesigner.inventory.InventoryDemand;
import com.beerdesigner.inventory.InventoryService;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.Time;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

class BrewDayServiceTest {
  private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
  private final InventoryService inventory = mock(InventoryService.class);
  private final BrewDayService service = new BrewDayService(jdbc, inventory);

  @BeforeEach void authenticate() {
    com.beerdesigner.TestSecurity.asAdmin();
    when(jdbc.queryForObject(anyString(), any(Class.class), any(Object[].class))).thenReturn(1);
    when(jdbc.update(anyString(), any(Object[].class))).thenReturn(1);
  }
  @AfterEach void clearAuthentication() { com.beerdesigner.TestSecurity.clear(); }

  @Test
  void savesTheSheetAndEveryProductionRecord() {
    BrewDayDto sheet = sheet();
    when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenReturn(List.of(sheet));

    BrewDayDto saved = service.save("brew-route-id", sheet);

    assertThat(saved).isSameAs(sheet);
    verify(jdbc, times(13)).update(anyString(), any(Object[].class));
    verify(inventory).syncBrewDay("brew-route-id", List.of());
  }

  @Test
  void mapsACompleteSheetAndItsChildrenFromJdbc() throws Exception {
    ResultSet rs = resultSet();
    when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenAnswer(invocation -> {
      RowMapper<?> mapper = invocation.getArgument(1);
      return List.of(mapper.mapRow(rs, 0));
    });

    List<BrewDayDto> result = service.findBetween(LocalDate.parse("2026-07-01"), LocalDate.parse("2026-07-31"));

    assertThat(result).hasSize(1);
    BrewDayDto mapped = result.getFirst();
    assertThat(mapped.id()).isEqualTo("brew-1");
    assertThat(mapped.malts()).hasSize(1);
    assertThat(mapped.hops()).hasSize(1);
    assertThat(mapped.yeasts()).hasSize(1);
    assertThat(mapped.additions()).hasSize(1);
    assertThat(mapped.events()).hasSize(1);
    assertThat(mapped.tasks()).hasSize(1);
  }

  @Test
  void reportsMissingSheetsAndFailedDeletes() {
    when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());
    assertThatThrownBy(() -> service.findById("missing")).isInstanceOf(BrewDayNotFoundException.class);

    when(jdbc.update(anyString(), any(Object[].class))).thenReturn(0);
    assertThatThrownBy(() -> service.delete("missing")).isInstanceOf(BrewDayNotFoundException.class);
  }

  @Test
  void deletesExistingSheets() {
    when(jdbc.update(anyString(), any(Object[].class))).thenReturn(1);
    service.delete("brew-1");
    verify(jdbc).update("DELETE FROM brew_days WHERE id = ? AND owner_id=?", "brew-1",
        com.beerdesigner.TestSecurity.USER_ID);
  }

  @Test
  void usesStockOnlyWhileTheBrewDayIsRunningOrFinished() {
    assertThat(BrewDayService.inventoryDemands(sheet("planificada", ""))).isEmpty();
    assertThat(BrewDayService.inventoryDemands(sheet("cancelada", ""))).isEmpty();

    for (String status : List.of("en curso", "terminada")) {
      assertThat(BrewDayService.inventoryDemands(sheet(status, "")).stream().filter(java.util.Objects::nonNull))
          .containsExactlyInAnyOrder(
              InventoryDemand.of("malts", "pale", BigDecimal.ONE, "kg"),
              InventoryDemand.of("hops", "citra", BigDecimal.ONE, "g"),
              InventoryDemand.of("yeasts", "london", BigDecimal.ONE, "paquetes"),
              InventoryDemand.of("salts", "gypsum", BigDecimal.ONE, "g"),
              InventoryDemand.of("hops", "citra", decimal("50"), "g"));
    }
  }

  @Test
  void doesNotUseTheStockOfASubstitutedIngredientOrACancelledTask() {
    assertThat(BrewDayService.inventoryDemands(sheet("terminada", "Otra malta")).stream()
        .filter(java.util.Objects::nonNull).map(demand -> demand.key().ingredientId()))
        .doesNotContain("pale");
    BrewDayTaskDto cancelled = new BrewDayTaskDto(LocalDate.parse("2026-07-16"), LocalTime.of(10, 0), "dry hop",
        "Dry hop", "cancelada", "", "hops", "mosaic", decimal("50"), "g");
    BrewDayDto day = sheet("terminada", "");
    BrewDayDto withCancelled = new BrewDayDto(day.id(), day.recipeId(), day.recipeName(), day.title(), day.batchNumber(),
        day.brewDate(), day.startTime(), day.endTime(), day.status(), day.brewer(), null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null, null, null, null, null, "", "",
        List.of(), List.of(), null, List.of(), List.of(), List.of(cancelled), null, null);
    assertThat(BrewDayService.inventoryDemands(withCancelled)).isEmpty();
  }

  private BrewDayDto sheet() { return sheet("", ""); }

  private BrewDayDto sheet(String status, String maltSubstitute) {
    BigDecimal one = BigDecimal.ONE;
    return new BrewDayDto(
        "body-id", "recipe-1", "NEIPA", "Brew NEIPA", "L-001", LocalDate.parse("2026-07-13"),
        LocalTime.of(9, 0), LocalTime.of(15, 0), status, "", null, null, null, null, one, one, one, one, one, one, one,
        new BigDecimal("5.2"), new BigDecimal("5.5"), one, one, one, one, one, one, "", "",
        List.of(new BrewDayMaltDto("Pale", one, one, maltSubstitute, "", decimal("100"), "LOT-M", "pale")),
        List.of(new BrewDayHopDto("Citra", one, one, 20, 20, decimal("80"), decimal("80"), "whirlpool", "", "", "LOT-H", "citra")),
        List.of(new BrewDayYeastDto("London", one, one, "paquetes", "", decimal("19"), "", "london")),
        List.of(new BrewDayAdditionDto("Gypsum", "", one, one, "agua", 10, 10, decimal("100"), "", "", "", "salts", "gypsum")),
        List.of(new BrewDayEventDto(LocalTime.of(10, 0), "", "", "", "")),
        List.of(new BrewDayTaskDto(LocalDate.parse("2026-07-16"), LocalTime.of(10, 0), "", "Dry hop", "", "", "hops", "citra", decimal("50"), "g")),
        null, null);
  }

  private ResultSet resultSet() throws Exception {
    ResultSet rs = mock(ResultSet.class);
    when(rs.getString(anyString())).thenAnswer(invocation -> switch ((String) invocation.getArgument(0)) {
      case "id" -> "brew-1";
      case "recipe_id" -> "recipe-1";
      case "recipe_name" -> "NEIPA";
      default -> "value";
    });
    when(rs.getBigDecimal(anyString())).thenReturn(BigDecimal.ONE);
    when(rs.getObject("brew_date", LocalDate.class)).thenReturn(LocalDate.parse("2026-07-13"));
    when(rs.getObject("task_date", LocalDate.class)).thenReturn(LocalDate.parse("2026-07-16"));
    when(rs.getObject("updated_at", OffsetDateTime.class)).thenReturn(OffsetDateTime.parse("2026-07-13T09:00:00Z"));
    when(rs.getTime(anyString())).thenReturn(Time.valueOf("09:00:00"));
    when(rs.getInt(anyString())).thenReturn(10);
    when(rs.wasNull()).thenReturn(false);
    return rs;
  }

  private BigDecimal decimal(String value) {
    return new BigDecimal(value);
  }
}
