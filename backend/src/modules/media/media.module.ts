import { Module } from "@nestjs/common";
import { MediaController } from "./media.controller";
import { MediaQueueService } from "./media-queue.service";
import { MediaService } from "./media.service";

@Module({
  controllers: [MediaController],
  providers: [MediaService, MediaQueueService],
  exports: [MediaService, MediaQueueService],
})
export class MediaModule {}

