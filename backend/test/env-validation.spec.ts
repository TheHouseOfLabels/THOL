import { validateBackendEnv } from "../src/config/env.schema";

describe("Backend environment validation", () => {
  const validDevEnv = {
    NODE_ENV: "development",
    PORT: "4000",
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/thol_dev",
    SUPABASE_URL: "https://devref.supabase.co",
    CORS_ALLOWED_ORIGINS: "http://localhost:3000,http://localhost:3001",
    MFA_ENFORCEMENT_MODE: "strict",
  };

  it("resolves valid development configuration and derives Supabase defaults", () => {
    const parsed = validateBackendEnv(validDevEnv);
    expect(parsed.PORT).toBe(4000);
    expect(parsed.resolvedJwksUrl).toBe(
      "https://devref.supabase.co/auth/v1/.well-known/jwks.json",
    );
    expect(parsed.resolvedJwtIssuer).toBe("https://devref.supabase.co/auth/v1");
    expect(parsed.resolvedAllowedOrigins).toEqual([
      "http://localhost:3000",
      "http://localhost:3001",
    ]);
  });

  it("rejects non-postgres DATABASE_URL", () => {
    expect(() =>
      validateBackendEnv({
        ...validDevEnv,
        DATABASE_URL: "mysql://user:pass@localhost:3306/db",
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it("rejects REDIS_ENABLED=true when REDIS_URL is missing", () => {
    expect(() =>
      validateBackendEnv({
        ...validDevEnv,
        REDIS_ENABLED: "true",
      }),
    ).toThrow(/REDIS_URL/);
  });

  it("rejects wildcard CORS, disabled MFA, and missing production secrets in production", () => {
    expect(() =>
      validateBackendEnv({
        ...validDevEnv,
        NODE_ENV: "production",
        CORS_ALLOWED_ORIGINS: "*",
        MFA_ENFORCEMENT_MODE: "off",
      }),
    ).toThrow(/DIRECT_DATABASE_URL.*SUPABASE_SERVICE_ROLE_KEY.*MFA_ENFORCEMENT_MODE/);
  });

  it("rejects placeholder secret strings in staging", () => {
    expect(() =>
      validateBackendEnv({
        ...validDevEnv,
        NODE_ENV: "staging",
        DIRECT_DATABASE_URL: "postgresql://postgres:pass@db.host:5432/staging",
        SUPABASE_SERVICE_ROLE_KEY: "replace-with-dev-supabase-service-role-key",
        MFA_ENFORCEMENT_MODE: "strict",
      }),
    ).toThrow(/Placeholder/);
  });

  it("rejects sandbox payment gateway and default thol-dev secrets in production", () => {
    expect(() =>
      validateBackendEnv({
        ...validDevEnv,
        NODE_ENV: "production",
        DIRECT_DATABASE_URL: "postgresql://postgres:pass@db.host:5432/prod",
        SUPABASE_SERVICE_ROLE_KEY: "srv_real_prod_key_example_1234567890",
        MFA_ENFORCEMENT_MODE: "strict",
        ALLOW_SANDBOX_PAYMENT_GATEWAY: "true",
      }),
    ).toThrow(/ALLOW_SANDBOX_PAYMENT_GATEWAY.*thol-dev-/);
  });
});

