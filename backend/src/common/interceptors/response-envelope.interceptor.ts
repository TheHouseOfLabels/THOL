import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Observable } from "rxjs";
import { map } from "rxjs/operators";
import type { RequestWithActor } from "../decorators/current-actor.decorator";

export const SKIP_ENVELOPE_KEY = "thol:skip_envelope";
export const SkipEnvelope = () => SetMetadata(SKIP_ENVELOPE_KEY, true);

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_ENVELOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (skip) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<RequestWithActor>();
    const requestId = request.correlationId ?? "unknown";

    return next.handle().pipe(
      map((payload: unknown) => {
        if (payload !== null && typeof payload === "object") {
          const obj = payload as Record<string, unknown>;
          const isSuccessEnvelope =
            obj.success === true && "data" in obj && "requestId" in obj;
          const isErrorEnvelope = obj.success === false && "error" in obj;
          if (isSuccessEnvelope || isErrorEnvelope) {
            return payload;
          }
        }
        return {
          success: true as const,
          data: payload,
          requestId,
        };
      }),
    );
  }
}

