package com.beerdesigner.inventory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.beerdesigner.inventory.InventoryDtos.InventoryLotDto;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class InventoryControllerTest {
  @Test
  void delegatesEveryOperationToTheService() {
    InventoryService service = mock(InventoryService.class);
    InventoryController controller = new InventoryController(service);
    InventoryLotDto lot = mock(InventoryLotDto.class);
    UUID id = UUID.randomUUID();
    when(service.findLots()).thenReturn(List.of(lot));
    when(service.createLot(lot)).thenReturn(lot);
    when(service.updateLot(id, lot)).thenReturn(lot);

    assertThat(controller.lots()).containsExactly(lot);
    assertThat(controller.create(lot)).isSameAs(lot);
    assertThat(controller.update(id, lot)).isSameAs(lot);
    controller.delete(id);
    verify(service).deleteLot(id);
  }
}
