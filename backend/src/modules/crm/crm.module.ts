import { Module } from "@nestjs/common";
import { AdminCrmController } from "./crm.controller";
import { CrmService } from "./crm.service";

@Module({
  controllers: [AdminCrmController],
  providers: [CrmService],
  exports: [CrmService],
})
export class CrmModule {}

