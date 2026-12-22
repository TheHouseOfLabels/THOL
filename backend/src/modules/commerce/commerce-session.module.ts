import { Module } from "@nestjs/common";
import { StoreSessionService } from "./store-session.service";

@Module({
  providers: [StoreSessionService],
  exports: [StoreSessionService],
})
export class CommerceSessionModule {}

