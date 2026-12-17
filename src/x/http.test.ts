import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeWorker } from "../worker";

const AUTHORIZATION = `Basic ${btoa("test:password")}`;

function request(path: string, init: RequestInit = {}) {
  const worker = makeWorker({
    ...env,
    PRIVATE_BASIC_AUTH_PASSWORD: "password",
    PRIVATE_BASIC_AUTH_USERNAME: "test",
    X_BEARER: "test-bearer",
    X_COOKIE: "ct0=test",
    X1_COOKIE: "ct0=test",
    X2_COOKIE: "ct0=test",
    X3_COOKIE: "ct0=test",
  });
  return worker.fetch(
    new Request(`https://run.gmcabrita.com${path}`, {
      ...init,
      headers: { authorization: AUTHORIZATION },
    }),
  );
}

afterEach(async () => {
  vi.restoreAllMocks();
  await env.RUN_GMC_X_CACHE_KV.delete("rss.x:example");
  await env.RUN_GMC_X_CACHE_KV.delete("rss.x:example:public");
});

describe("x HTTP routes", () => {
  it("rejects a bad blocklist limit", async () => {
    const response = await request("/x.blocklist?limit=0", { method: "POST" });
    expect(response.status).toBe(400);
    expect(await response.text()).toBe("limit must be a whole number from 1 to 1000");
  });

  it("requires a userName", async () => {
    const response = await request("/rss.x");
    expect(response.status).toBe(400);
    expect(await response.text()).toBe("no userName provided");
  });

  it("answers 429 with Retry-After when X rate limits", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("", { status: 429 }));
    const response = await request("/rss.x?userName=example");
    expect(response.status).toBe(429);
    expect(await response.text()).toBe("Rate Limited");
    const retryAfter = Number(response.headers.get("Retry-After"));
    expect(retryAfter).toBeGreaterThanOrEqual(120);
    expect(retryAfter).toBeLessThanOrEqual(240);
  });

  it("serves a cached feed with the remaining TTL as max-age", async () => {
    await env.RUN_GMC_X_CACHE_KV.put("rss.x:example", "<rss/>", {
      metadata: { expiresAt: Date.now() + 60_500 },
    });
    const response = await request("/rss.x?userName=example");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("max-age=61");
    expect(await response.text()).toBe("<rss/>");
  });

  it("serves a removal notice instead of posts for a protected profile on the public feed", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        data: {
          user: {
            result: {
              legacy: { name: "Example", protected: true, screen_name: "example" },
              rest_id: "1",
            },
          },
        },
      }),
    );
    const response = await request("/rss.x?userName=example&public=true");
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain("<link>https://x.com/example</link>");
    expect(body.match(/<item>/g)).toHaveLength(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(new Request(fetchSpy.mock.calls[0][0]).url).toContain("/UserByScreenName?");
  });

  it("reports blocklist failures as JSON with status 500", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("", { status: 503 }));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await request("/x.blocklist?limit=1");
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(expect.any(AggregateError));
    expect(response.status).toBe(500);
    const { errors } = await response.json<{ errors: Array<string> }>();
    expect(errors).toContain(
      'X blocklist source "clankwall" failed: https://clankwall.vogel.dev/api/usernames.txt returned HTTP 503',
    );
  });
});
