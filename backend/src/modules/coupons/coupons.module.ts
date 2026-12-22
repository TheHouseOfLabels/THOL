import { Module } from "@nestjs/common";
import { CommerceSessionModule } from "../commerce/commerce-session.module";
import {
  AdminCouponsController,
  StoreCouponsController,
} from "./coupons.controller";
import { CouponsService } from "./coupons.service";

@Module({
  imports: [CommerceSessionModule],
  controllers: [AdminCouponsController, StoreCouponsController],
  providers: [CouponsService],
  exports: [CouponsService],
})
export class CouponsModule {}
