import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_KEY = "thol:is_public";

/**
 * Marks a controller or handler as publicly accessible without a Supabase JWT.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

