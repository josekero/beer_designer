//------------------------------------------------
//
// Jose Antonio Quero, @ 10 July 2026
// Latest Revision: 10 July 2026
//
//------------------------------------------------

package com.beerdesigner.brewday;

import com.beerdesigner.auth.UserContext;
import com.beerdesigner.brewday.BrewDayDtos.BrewDayDto;
import com.beerdesigner.brewday.BrewDayDtos.BrewDayEventDto;
import com.beerdesigner.brewday.BrewDayDtos.BrewDayHopDto;
import com.beerdesigner.brewday.BrewDayDtos.BrewDayMaltDto;
import com.beerdesigner.brewday.BrewDayDtos.BrewDayAdditionDto;
import com.beerdesigner.brewday.BrewDayDtos.BrewDayTaskDto;
import com.beerdesigner.brewday.BrewDayDtos.BrewDayYeastDto;
import com.beerdesigner.inventory.InventoryDemand;
import com.beerdesigner.inventory.InventoryService;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BrewDayService {
  private static final String INGREDIENT_NAME_COLUMN = "ingredient_name";
  private static final String LOT_NUMBER_COLUMN = "lot_number";
  private static final String NOTES_COLUMN = "notes";
  private static final String INGREDIENT_TYPE_COLUMN = "ingredient_type";
  private static final String INGREDIENT_ID_COLUMN = "ingredient_id";
  private static final List<String> CONSUMING_STATUSES = List.of("en curso", "terminada");

  private final JdbcTemplate jdbcTemplate;
  private final InventoryService inventory;

  public BrewDayService(JdbcTemplate jdbcTemplate, InventoryService inventory) {
    this.jdbcTemplate = jdbcTemplate;
    this.inventory = inventory;
  }

  public List<BrewDayDto> findBetween(LocalDate from, LocalDate to) {
    return jdbcTemplate.query("""
        SELECT bd.*, r.name AS recipe_name, b.name AS brewery_name,
          b.untappd_url AS brewery_untappd_url, b.logo_stored_name AS brewery_logo_stored_name
        FROM brew_days bd
        JOIN recipes r ON r.id = bd.recipe_id
        LEFT JOIN breweries b ON b.id = bd.brewery_id
        WHERE bd.owner_id=? AND (bd.brew_date BETWEEN ? AND ?
           OR EXISTS (SELECT 1 FROM brew_day_tasks t WHERE t.brew_day_id=bd.id AND t.task_date BETWEEN ? AND ?))
        ORDER BY bd.brew_date ASC, bd.start_time ASC
        """, (rs, rowNum) -> toDto(rs), UserContext.userId(), from, to, from, to);
  }

  public BrewDayDto findById(String id) {
    return jdbcTemplate.query("""
        SELECT bd.*, r.name AS recipe_name, b.name AS brewery_name,
          b.untappd_url AS brewery_untappd_url, b.logo_stored_name AS brewery_logo_stored_name
        FROM brew_days bd
        JOIN recipes r ON r.id = bd.recipe_id
        LEFT JOIN breweries b ON b.id = bd.brewery_id
        WHERE bd.id = ? AND bd.owner_id=?
        """, (rs, rowNum) -> toDto(rs), id, UserContext.userId()).stream()
        .findFirst()
        .orElseThrow(() -> new BrewDayNotFoundException(id));
  }

  @Transactional
  public BrewDayDto save(String id, BrewDayDto brewDay) {
    var ownerId = UserContext.userId();
    id = ownedId(id, ownerId);
    Integer recipeOwned = jdbcTemplate.queryForObject("SELECT count(*) FROM recipes WHERE id=? AND owner_id=?", Integer.class, brewDay.recipeId(), ownerId);
    if (recipeOwned == null || recipeOwned == 0) throw new BrewDayNotFoundException(id);
    if (brewDay.breweryId() != null && !brewDay.breweryId().isBlank()) {
      Integer breweryOwned = jdbcTemplate.queryForObject("SELECT count(*) FROM breweries WHERE id=? AND owner_id=?", Integer.class, brewDay.breweryId(), ownerId);
      if (breweryOwned == null || breweryOwned == 0) throw new BrewDayNotFoundException(id);
    }
    int changed = jdbcTemplate.update("""
        INSERT INTO brew_days (
          id, owner_id, recipe_id, title, batch_number, brew_date, start_time, end_time, status,
          brewer, brewery_id, target_volume_l, actual_volume_l, target_og, actual_og, target_fg,
          actual_fg, actual_abv, mash_ph, sparge_ph, water_calcium, water_magnesium,
          water_sodium, water_sulfate, water_chloride, water_bicarbonate, water_notes, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET
          recipe_id = EXCLUDED.recipe_id,
          title = EXCLUDED.title,
          batch_number = EXCLUDED.batch_number,
          brew_date = EXCLUDED.brew_date,
          start_time = EXCLUDED.start_time,
          end_time = EXCLUDED.end_time,
          status = EXCLUDED.status,
          brewer = EXCLUDED.brewer,
          brewery_id = EXCLUDED.brewery_id,
          target_volume_l = EXCLUDED.target_volume_l,
          actual_volume_l = EXCLUDED.actual_volume_l,
          target_og = EXCLUDED.target_og,
          actual_og = EXCLUDED.actual_og,
          target_fg = EXCLUDED.target_fg,
          actual_fg = EXCLUDED.actual_fg,
          actual_abv = EXCLUDED.actual_abv,
          mash_ph = EXCLUDED.mash_ph,
          sparge_ph=EXCLUDED.sparge_ph, water_calcium=EXCLUDED.water_calcium,
          water_magnesium=EXCLUDED.water_magnesium, water_sodium=EXCLUDED.water_sodium,
          water_sulfate=EXCLUDED.water_sulfate, water_chloride=EXCLUDED.water_chloride,
          water_bicarbonate=EXCLUDED.water_bicarbonate, water_notes=EXCLUDED.water_notes,
          notes = EXCLUDED.notes,
          updated_at = now()
        WHERE brew_days.owner_id=EXCLUDED.owner_id
        """,
        id, ownerId, brewDay.recipeId(), brewDay.title(), brewDay.batchNumber(), brewDay.brewDate(),
        brewDay.startTime(), brewDay.endTime(), blankDefault(brewDay.status(), "planificada"),
        blankDefault(brewDay.brewer(), ""), blankToNull(brewDay.breweryId()), brewDay.targetVolumeL(), brewDay.actualVolumeL(),
        brewDay.targetOg(), brewDay.actualOg(), brewDay.targetFg(), brewDay.actualFg(),
        brewDay.actualAbv(), brewDay.mashPh(), brewDay.spargePh(), brewDay.waterCalcium(),
        brewDay.waterMagnesium(), brewDay.waterSodium(), brewDay.waterSulfate(), brewDay.waterChloride(),
        brewDay.waterBicarbonate(), blankDefault(brewDay.waterNotes(), ""), blankDefault(brewDay.notes(), "")
    );

    if (changed == 0) throw new BrewDayNotFoundException(id);

    replaceChildren(id, brewDay);
    inventory.syncBrewDay(id, inventoryDemands(brewDay));
    return findById(id);
  }

  /** A planned or cancelled brew day uses nothing, so saving it gives back whatever it had taken. */
  static List<InventoryDemand> inventoryDemands(BrewDayDto brewDay) {
    List<InventoryDemand> demands = new ArrayList<>();
    if (!CONSUMING_STATUSES.contains(brewDay.status())) return demands;
    for (var item : brewDay.malts()) {
      if (isBlank(item.substituteName()))
        demands.add(InventoryDemand.of("malts", item.ingredientId(), item.actualAmountKg(), "kg"));
    }
    for (var item : brewDay.hops()) {
      if (isBlank(item.substituteName()))
        demands.add(InventoryDemand.of("hops", item.ingredientId(), item.actualAmountG(), "g"));
    }
    if (brewDay.yeasts() != null) {
      for (var item : brewDay.yeasts())
        demands.add(InventoryDemand.of("yeasts", item.ingredientId(), item.actualAmount(), item.unit()));
    }
    for (var item : brewDay.additions()) {
      demands.add(InventoryDemand.of(item.ingredientType(), item.ingredientId(), item.actualAmountG(), "g"));
    }
    for (var item : brewDay.tasks()) {
      if (!"cancelada".equals(item.status()))
        demands.add(InventoryDemand.of(item.ingredientType(), item.ingredientId(), item.amount(), item.unit()));
    }
    return demands;
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }

  private String ownedId(String requestedId, java.util.UUID ownerId) {
    if (UserContext.isAdmin()) return requestedId;
    String prefix = "u-" + ownerId.toString().substring(0, 8) + "-";
    return requestedId.startsWith(prefix) ? requestedId : prefix + requestedId;
  }

  @Transactional
  public void delete(String id){if(jdbcTemplate.update("DELETE FROM brew_days WHERE id = ? AND owner_id=?",id,UserContext.userId())==0)throw new BrewDayNotFoundException(id);}

  private void replaceChildren(String id, BrewDayDto brewDay) {
    jdbcTemplate.update("DELETE FROM brew_day_malts WHERE brew_day_id = ?", id);
    jdbcTemplate.update("DELETE FROM brew_day_hops WHERE brew_day_id = ?", id);
    jdbcTemplate.update("DELETE FROM brew_day_yeasts WHERE brew_day_id = ?", id);
    jdbcTemplate.update("DELETE FROM brew_day_events WHERE brew_day_id = ?", id);
    jdbcTemplate.update("DELETE FROM brew_day_additions WHERE brew_day_id = ?", id);
    jdbcTemplate.update("DELETE FROM brew_day_tasks WHERE brew_day_id = ?", id);

    for (int index = 0; index < brewDay.malts().size(); index++) {
      var item = brewDay.malts().get(index);
      jdbcTemplate.update("""
          INSERT INTO brew_day_malts (
            brew_day_id, ingredient_name, planned_amount_kg, actual_amount_kg,
            substitute_name, notes, planned_percent, lot_number, ingredient_id, position
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          """, id, item.ingredientName(), item.plannedAmountKg(), item.actualAmountKg(),
          blankDefault(item.substituteName(), ""), blankDefault(item.notes(), ""), item.plannedPercent(),blankDefault(item.lotNumber(),""),blankToNull(item.ingredientId()),index);
    }

    for (int index = 0; index < brewDay.hops().size(); index++) {
      var item = brewDay.hops().get(index);
      jdbcTemplate.update("""
          INSERT INTO brew_day_hops (
            brew_day_id, ingredient_name, planned_amount_g, actual_amount_g,
            planned_time_min, actual_time_min, planned_temperature_c, actual_temperature_c, use, substitute_name, notes, lot_number, ingredient_id, position
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          """, id, item.ingredientName(), item.plannedAmountG(), item.actualAmountG(),
          item.plannedTimeMin(), item.actualTimeMin(),item.plannedTemperatureC(),item.actualTemperatureC(),blankDefault(item.use(), ""),
          blankDefault(item.substituteName(), ""), blankDefault(item.notes(), ""),blankDefault(item.lotNumber(),""),blankToNull(item.ingredientId()),index);
    }

    if(brewDay.yeasts()!=null)for(int index=0;index<brewDay.yeasts().size();index++){var item=brewDay.yeasts().get(index);jdbcTemplate.update("INSERT INTO brew_day_yeasts (brew_day_id,ingredient_name,planned_amount,actual_amount,unit,lot_number,pitch_temp_c,notes,ingredient_id,position) VALUES (?,?,?,?,?,?,?,?,?,?)",id,item.ingredientName(),item.plannedAmount(),item.actualAmount(),blankDefault(item.unit(),"g"),blankDefault(item.lotNumber(),""),item.pitchTempC(),blankDefault(item.notes(),""),blankToNull(item.ingredientId()),index);}

    for (int index = 0; index < brewDay.events().size(); index++) {
      var item = brewDay.events().get(index);
      jdbcTemplate.update("""
          INSERT INTO brew_day_events (
            brew_day_id, event_time, type, description, value, unit, position
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          """, id, item.eventTime(), blankDefault(item.type(), ""), blankDefault(item.description(), ""),
          blankDefault(item.value(), ""), blankDefault(item.unit(), ""), index);
    }
    for (int index = 0; index < brewDay.additions().size(); index++) {
      var item=brewDay.additions().get(index);
      jdbcTemplate.update("""
          INSERT INTO brew_day_additions (brew_day_id,ingredient_name,brand,planned_amount_g,actual_amount_g,stage,planned_time_min,actual_time_min,temperature_c,day_label,notes,lot_number,ingredient_type,ingredient_id,position)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
          """, id,item.ingredientName(),item.brand(),item.plannedAmountG(),item.actualAmountG(),item.stage(),item.plannedTimeMin(),item.actualTimeMin(),item.temperatureC(),item.dayLabel(),item.notes(),blankDefault(item.lotNumber(),""),blankToNull(item.ingredientType()),blankToNull(item.ingredientId()),index);
    }
    for (int index=0; index<brewDay.tasks().size(); index++) {
      var item=brewDay.tasks().get(index);
      jdbcTemplate.update("INSERT INTO brew_day_tasks (brew_day_id,task_date,task_time,type,title,status,notes,ingredient_type,ingredient_id,amount,unit,position) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
          id,item.taskDate(),item.taskTime(),blankDefault(item.type(),"tarea"),item.title(),blankDefault(item.status(),"pendiente"),blankDefault(item.notes(),""),blankToNull(item.ingredientType()),blankToNull(item.ingredientId()),item.amount(),blankToNull(item.unit()),index);
    }
  }

  private BrewDayDto toDto(ResultSet rs) throws SQLException {
    var id = rs.getString("id");
    return new BrewDayDto(
        id,
        rs.getString("recipe_id"),
        rs.getString("recipe_name"),
        rs.getString("title"),
        rs.getString("batch_number"),
        rs.getObject("brew_date", LocalDate.class),
        rs.getTime("start_time").toLocalTime(),
        rs.getTime("end_time").toLocalTime(),
        rs.getString("status"),
        rs.getString("brewer"),
        rs.getString("brewery_id"),
        rs.getString("brewery_name"),
        rs.getString("brewery_untappd_url"),
        rs.getString("brewery_logo_stored_name") == null ? null : "/api/breweries/" + rs.getString("brewery_id") + "/logo",
        rs.getBigDecimal("target_volume_l"),
        rs.getBigDecimal("actual_volume_l"),
        rs.getBigDecimal("target_og"),
        rs.getBigDecimal("actual_og"),
        rs.getBigDecimal("target_fg"),
        rs.getBigDecimal("actual_fg"),
        rs.getBigDecimal("actual_abv"),
        rs.getBigDecimal("mash_ph"),
        rs.getBigDecimal("sparge_ph"), rs.getBigDecimal("water_calcium"), rs.getBigDecimal("water_magnesium"),
        rs.getBigDecimal("water_sodium"), rs.getBigDecimal("water_sulfate"), rs.getBigDecimal("water_chloride"),
        rs.getBigDecimal("water_bicarbonate"), rs.getString("water_notes"),
        rs.getString(NOTES_COLUMN),
        malts(id),
        hops(id),
        yeasts(id),
        additions(id),
        events(id),
        tasks(id),
        rs.getObject("updated_at", java.time.OffsetDateTime.class),
        inventory.findUsage(id)
    );
  }

  private List<BrewDayMaltDto> malts(String id) {
    return jdbcTemplate.query("""
        SELECT * FROM brew_day_malts WHERE brew_day_id = ? ORDER BY position ASC
        """, (rs, rowNum) -> new BrewDayMaltDto(
        rs.getString(INGREDIENT_NAME_COLUMN),
        rs.getBigDecimal("planned_amount_kg"),
        rs.getBigDecimal("actual_amount_kg"),
        rs.getString("substitute_name"),
        rs.getString(NOTES_COLUMN), rs.getBigDecimal("planned_percent"),rs.getString(LOT_NUMBER_COLUMN),
        rs.getString(INGREDIENT_ID_COLUMN)
    ), id);
  }

  private List<BrewDayHopDto> hops(String id) {
    return jdbcTemplate.query("""
        SELECT * FROM brew_day_hops WHERE brew_day_id = ? ORDER BY position ASC
        """, (rs, rowNum) -> new BrewDayHopDto(
        rs.getString(INGREDIENT_NAME_COLUMN),
        rs.getBigDecimal("planned_amount_g"),
        rs.getBigDecimal("actual_amount_g"),
        nullableInt(rs, "planned_time_min"),
        nullableInt(rs, "actual_time_min"),
        rs.getBigDecimal("planned_temperature_c"),
        rs.getBigDecimal("actual_temperature_c"),
        rs.getString("use"),
        rs.getString("substitute_name"),
        rs.getString(NOTES_COLUMN),rs.getString(LOT_NUMBER_COLUMN),rs.getString(INGREDIENT_ID_COLUMN)
    ), id);
  }

  private List<BrewDayYeastDto> yeasts(String id){return jdbcTemplate.query("SELECT * FROM brew_day_yeasts WHERE brew_day_id=? ORDER BY position",(rs,n)->new BrewDayYeastDto(rs.getString(INGREDIENT_NAME_COLUMN),rs.getBigDecimal("planned_amount"),rs.getBigDecimal("actual_amount"),rs.getString("unit"),rs.getString(LOT_NUMBER_COLUMN),rs.getBigDecimal("pitch_temp_c"),rs.getString(NOTES_COLUMN),rs.getString(INGREDIENT_ID_COLUMN)),id);}

  private List<BrewDayEventDto> events(String id) {
    return jdbcTemplate.query("""
        SELECT * FROM brew_day_events WHERE brew_day_id = ? ORDER BY position ASC
        """, (rs, rowNum) -> new BrewDayEventDto(
        rs.getTime("event_time") == null ? null : rs.getTime("event_time").toLocalTime(),
        rs.getString("type"),
        rs.getString("description"),
        rs.getString("value"),
        rs.getString("unit")
    ), id);
  }

  private List<BrewDayAdditionDto> additions(String id) {
    return jdbcTemplate.query("SELECT * FROM brew_day_additions WHERE brew_day_id=? ORDER BY position", (rs,n) -> new BrewDayAdditionDto(
        rs.getString(INGREDIENT_NAME_COLUMN),rs.getString("brand"),rs.getBigDecimal("planned_amount_g"),rs.getBigDecimal("actual_amount_g"),
        rs.getString("stage"),nullableInt(rs,"planned_time_min"),nullableInt(rs,"actual_time_min"),rs.getBigDecimal("temperature_c"),rs.getString("day_label"),rs.getString(NOTES_COLUMN),rs.getString(LOT_NUMBER_COLUMN),
        rs.getString(INGREDIENT_TYPE_COLUMN),rs.getString(INGREDIENT_ID_COLUMN)
    ), id);
  }

  private List<BrewDayTaskDto> tasks(String id) {
    return jdbcTemplate.query("SELECT * FROM brew_day_tasks WHERE brew_day_id=? ORDER BY task_date,position", (rs,n)->new BrewDayTaskDto(
        rs.getObject("task_date",LocalDate.class),rs.getTime("task_time").toLocalTime(),rs.getString("type"),rs.getString("title"),rs.getString("status"),rs.getString(NOTES_COLUMN),
        rs.getString(INGREDIENT_TYPE_COLUMN),rs.getString(INGREDIENT_ID_COLUMN),rs.getBigDecimal("amount"),rs.getString("unit")
    ),id);
  }

  private Integer nullableInt(ResultSet rs, String column) throws SQLException {
    int value = rs.getInt(column);
    return rs.wasNull() ? null : value;
  }

  private String blankDefault(String value, String fallback) {
    return value == null || value.isBlank() ? fallback : value;
  }

  private String blankToNull(String value) {
    return value == null || value.isBlank() ? null : value;
  }
}

class BrewDayNotFoundException extends RuntimeException {
  BrewDayNotFoundException(String id) {
    super("Brew day not found: " + id);
  }
}
