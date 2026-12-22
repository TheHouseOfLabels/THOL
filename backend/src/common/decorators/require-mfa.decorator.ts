import { SetMetadata } from "@nestjs/common";

export const REQUIRE_MFA_KEY = "thol:require_mfa";

/**
 * Enforces elevated Supabase authentication assurance (`aal === 'aal2'`) on sensitive operations.
 */
export const RequireMfa = () => SetMetadata(REQUIRE_MFA_KEY, true);

