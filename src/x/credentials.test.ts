import { describe, expect, it, vi } from "vitest";
import { getCsrfTokenFromCookie, resolveCredentials } from "./credentials";

type TestEnv = Parameters<typeof resolveCredentials>[0];

function createEnv(overrides: Partial<TestEnv> = {}): TestEnv {
  return {
    X_BEARER: "bearer",
    X_COOKIE: "guest_id=default; ct0=default-csrf; auth_token=default",
    X1_COOKIE: "guest_id=x1; ct0=x1-csrf; auth_token=x1",
    X2_COOKIE: "guest_id=x2; ct0=x2-csrf; auth_token=x2",
    X3_COOKIE: "guest_id=x3; ct0=x3-csrf; auth_token=x3",
    ...overrides,
  };
}

describe("x credentials", () => {
  it("returns default credentials when public is false", () => {
    const env = createEnv();

    expect(resolveCredentials(env, false)).toEqual({
      bearer: "bearer",
      cookie: "guest_id=default; ct0=default-csrf; auth_token=default",
    });
  });

  it("uses a random public account when public is true", () => {
    const env = createEnv();
    vi.spyOn(Math, "random")
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.4)
      .mockReturnValueOnce(0.9);

    expect(resolveCredentials(env, true)).toEqual({
      bearer: "bearer",
      cookie: "guest_id=x1; ct0=x1-csrf; auth_token=x1",
    });
    expect(resolveCredentials(env, true)).toEqual({
      bearer: "bearer",
      cookie: "guest_id=x2; ct0=x2-csrf; auth_token=x2",
    });
    expect(resolveCredentials(env, true)).toEqual({
      bearer: "bearer",
      cookie: "guest_id=x3; ct0=x3-csrf; auth_token=x3",
    });
  });

  it("reads csrf token from cookie", () => {
    expect(getCsrfTokenFromCookie("guest_id=v; ct0=csrf-token; auth_token=v")).toBe("csrf-token");
  });

  it("requires csrf token in cookie", () => {
    expect(() => getCsrfTokenFromCookie("guest_id=v; auth_token=v")).toThrow(
      "X cookie missing ct0",
    );
  });
});
