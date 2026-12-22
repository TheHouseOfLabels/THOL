import { SetMetadata } from "@nestjs/common";

export const IS_OPTIONAL_AUTH_KEY = "thol:is_optional_auth";

/**
 * Allows unauthenticated requests (e.g. guest storefront shoppers) while strictly
 * verifying and attaching `request.actor` whenever a Bearer token header is provided.
 */
export const OptionalAuth = () => SetMetadata(IS_OPTIONAL_AUTH_KEY, true);

