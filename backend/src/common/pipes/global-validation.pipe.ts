import {
  ArgumentMetadata,
  BadRequestException,
  Injectable,
  PipeTransform,
} from "@nestjs/common";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function assertSafePayload(value: unknown, depth = 0): void {
  if (depth > 16) {
    throw new BadRequestException({
      code: "VALIDATION_ERROR",
      message: "Request payload exceeds maximum allowed nesting depth",
    });
  }
  if (value === null || typeof value !== "object") {
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      assertSafePayload(item, depth + 1);
    }
    return;
  }

  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: `Forbidden property key '${key}' in request payload`,
      });
    }
    assertSafePayload((value as Record<string, unknown>)[key], depth + 1);
  }
}

/**
 * Global request validation & payload-hygiene pipeline.
 * Complements route-level `ZodValidationPipe` schemas from `@thol/contracts` as a single validation system.
 */
@Injectable()
export class GlobalValidationPipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    if (
      metadata.type === "body" ||
      metadata.type === "query" ||
      metadata.type === "param"
    ) {
      assertSafePayload(value);
    }
    return value;
  }
}

