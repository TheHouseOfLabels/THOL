import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { ApiErrorCode, ApiErrorEnvelope } from "@thol/contracts";
import type { Response } from "express";
import type { RequestWithActor } from "../decorators/current-actor.decorator";

interface PgErrorShape {
  code?: string;
  constraint?: string;
  detail?: string;
  cause?: unknown;
}

function extractPgError(err: unknown, depth = 0): PgErrorShape | null {
  if (depth > 4 || typeof err !== "object" || err === null) {
    return null;
  }
  const candidate = err as PgErrorShape;
  if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) {
    return candidate;
  }
  if (candidate.cause) {
    return extractPgError(candidate.cause, depth + 1);
  }
  return null;
}

function mapStatusToErrorCode(status: number): ApiErrorCode {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return "VALIDATION_ERROR";
    case HttpStatus.UNAUTHORIZED:
      return "UNAUTHORIZED";
    case HttpStatus.FORBIDDEN:
      return "FORBIDDEN";
    case HttpStatus.NOT_FOUND:
      return "NOT_FOUND";
    case HttpStatus.CONFLICT:
      return "CONFLICT";
    case HttpStatus.TOO_MANY_REQUESTS:
      return "RATE_LIMITED";
    case HttpStatus.SERVICE_UNAVAILABLE:
      return "SERVICE_UNAVAILABLE";
    default:
      return status >= 500 ? "INTERNAL_ERROR" : "BAD_REQUEST";
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithActor>();
    const requestId = request.correlationId ?? "unknown";

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ApiErrorCode = "INTERNAL_ERROR";
    let message = "An unexpected internal error occurred";
    let details: Record<string, unknown> | undefined;

    let pgError: PgErrorShape | null = null;
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();

      if (typeof body === "string") {
        message = body;
        code = mapStatusToErrorCode(status);
      } else if (typeof body === "object" && body !== null) {
        const record = body as Record<string, unknown>;
        code =
          typeof record.code === "string"
            ? (record.code as ApiErrorCode)
            : mapStatusToErrorCode(status);
        if (typeof record.message === "string") {
          message = record.message;
        } else if (Array.isArray(record.message)) {
          message = record.message.join("; ");
        } else {
          message = exception.message;
        }
        if (typeof record.details === "object" && record.details !== null) {
          details = record.details as Record<string, unknown>;
        }
      }
    } else if ((pgError = extractPgError(exception)) !== null) {
      if (pgError.code === "23505") {
        status = HttpStatus.CONFLICT;
        code = "CONFLICT";
        message = "A record with this unique identifier already exists";
      } else if (pgError.code === "23503") {
        status = HttpStatus.CONFLICT;
        code = "CONFLICT";
        message =
          "Referenced record does not exist or cannot be removed while referenced";
      } else if (pgError.code === "23514") {
        status = HttpStatus.BAD_REQUEST;
        code = "VALIDATION_ERROR";
        message = "Database integrity constraint check failed";
      } else {
        this.logger.error(
          `Database error [${requestId}]: code=${pgError.code ?? "unknown"}`,
        );
      }
    } else {
      this.logger.error(
        `Unhandled exception [${requestId}]: ${exception instanceof Error ? exception.message : "unknown"}`,
      );
    }

    const envelope: ApiErrorEnvelope = {
      success: false,
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
      requestId,
      timestamp: new Date().toISOString(),
    };

    response.status(status).json(envelope);
  }
}

