package com.beerdesigner.inventory;

import com.beerdesigner.inventory.InventoryDtos.InventoryLotDto;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/inventory/lots")
public class InventoryController {
  private final InventoryService inventory;

  public InventoryController(InventoryService inventory) {
    this.inventory = inventory;
  }

  @GetMapping
  public List<InventoryLotDto> lots() {
    return inventory.findLots();
  }

  @PostMapping
  public InventoryLotDto create(@RequestBody InventoryLotDto lot) {
    return inventory.createLot(lot);
  }

  @PutMapping("/{id}")
  public InventoryLotDto update(@PathVariable UUID id, @RequestBody InventoryLotDto lot) {
    return inventory.updateLot(id, lot);
  }

  @DeleteMapping("/{id}")
  public void delete(@PathVariable UUID id) {
    inventory.deleteLot(id);
  }
}
