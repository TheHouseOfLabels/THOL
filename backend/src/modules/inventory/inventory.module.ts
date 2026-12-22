import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { InventoryController } from "./inventory.controller";
import { InventoryQueueService } from "./inventory-queue.service";
import { InventoryReservationService } from "./inventory-reservation.service";
import { InventoryService } from "./inventory.service";

@Module({
  imports: [AuditModule],
  controllers: [InventoryController],
  providers: [
    InventoryQueueService,
    InventoryService,
    InventoryReservationService,
  ],
  exports: [
    InventoryQueueService,
    InventoryService,
    InventoryReservationService,
  ],
})
export class InventoryModule {}

