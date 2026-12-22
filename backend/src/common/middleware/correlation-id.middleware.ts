import { Injectable, NestMiddleware } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const SAFE_CORRELATION_ID_REGEX = /^[A-Za-z0-9_.:-]{8,64}$/;

export interface RequestWithCorrelation extends Request {
  correlationId?: string;
}

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: RequestWithCorrelation, res: Response, next: NextFunction): void {
    const headerValue = req.header("x-request-id") ?? req.header("x-correlation-id");
    const correlationId =
      headerValue && SAFE_CORRELATION_ID_REGEX.test(headerValue)
        ? headerValue
        : randomUUID();

    req.correlationId = correlationId;
    (req as Request & { id?: string }).id = correlationId;
    res.setHeader("x-request-id", correlationId);
    next();
  }
}

