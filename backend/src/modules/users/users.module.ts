import { Module } from "@nestjs/common";
import { AddressesController, UsersController } from "./users.controller";
import { UsersService } from "./users.service";

@Module({
  controllers: [UsersController, AddressesController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

