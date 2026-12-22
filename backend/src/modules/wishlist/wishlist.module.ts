import { Module } from "@nestjs/common";
import { CartModule } from "../cart/cart.module";
import { CommerceSessionModule } from "../commerce/commerce-session.module";
import { InventoryModule } from "../inventory/inventory.module";
import { WishlistController } from "./wishlist.controller";
import { WishlistService } from "./wishlist.service";

@Module({
  imports: [CommerceSessionModule, InventoryModule, CartModule],
  controllers: [WishlistController],
  providers: [WishlistService],
  exports: [WishlistService],
})
export class WishlistModule {}

