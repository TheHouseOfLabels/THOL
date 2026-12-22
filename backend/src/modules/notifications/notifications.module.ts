import { Global, Module } from "@nestjs/common";
import {
  AdminNotificationsController,
  ResendWebhooksController,
} from "./notifications.controller";
import { NotificationsQueueService } from "./notifications-queue.service";
import { NotificationsService } from "./notifications.service";

@Global()
@Module({
  controllers: [AdminNotificationsController, ResendWebhooksController],
  providers: [NotificationsQueueService, NotificationsService],
  exports: [NotificationsQueueService, NotificationsService],
})
export class NotificationsModule {}

