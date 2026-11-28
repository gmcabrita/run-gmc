import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { privateBasicAuth } from "./privateBasicAuth";

const testEnv = {
  ...env,
  PRIVATE_BASIC_AUTH_PASSWORD: "password",
  PRIVATE_BASIC_AUTH_USERNAME: "user",
};

function request(authorization?: string) {
  const app = new Hono<{ Bindings: Env }>();
  app.get("/private", privateBasicAuth, (ctx) => ctx.text("secret"));
  const headers: Record<string, string> = authorization ? { authorization } : {};
  return app.request("/private", { headers }, testEnv);
}

describe("privateBasicAuth", () => {
  it("rejects requests without credentials", async () => {
    const response = await request();

    expect(response.status).toBe(401);
  });

  it("rejects wrong credentials", async () => {
    const response = await request(`Basic ${btoa("user:wrong")}`);

    expect(response.status).toBe(401);
  });

  it("lets the configured credentials through", async () => {
    const response = await request(`Basic ${btoa("user:password")}`);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("secret");
  });
});
