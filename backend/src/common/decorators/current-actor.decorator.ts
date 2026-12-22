import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { AuthenticatedActorDto } from "@thol/contracts";
import type { Request } from "express";

export interface RequestWithActor extends Request {
  correlationId?: string;
  actor?: AuthenticatedActorDto;
}

export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedActorDto | undefined => {
    const request = ctx.switchToHttp().getRequest<RequestWithActor>();
    return request.actor;
  },
);

