import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeWorker } from "../worker";

const PORTUGUESE_TITLE = "Música, audições e petições";
const CACHED_RSS = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>${PORTUGUESE_TITLE}</title></channel></rss>`;
const AGENDA_LX_KEY = "agenda-lx-eventos";
const X_CACHE_KEY = "rss.x:example:public";
const AUTHORIZATION = `Basic ${btoa("test:password")}`;

function request(path: string, init?: RequestInit) {
  const worker = makeWorker({
    ...env,
    PRIVATE_BASIC_AUTH_PASSWORD: "password",
    PRIVATE_BASIC_AUTH_USERNAME: "test",
    X_BEARER: "test-bearer",
    X1_COOKIE: "ct0=test",
    X2_COOKIE: "ct0=test",
    X3_COOKIE: "ct0=test",
  });
  return worker.fetch(new Request(`https://run.gmcabrita.com${path}`, init));
}

afterEach(async () => {
  vi.restoreAllMocks();
  await env.RUN_GMC_GENERIC_CACHE_KV.delete(AGENDA_LX_KEY);
  await env.RUN_GMC_X_CACHE_KV.delete(X_CACHE_KEY);
});

describe("RSS response encoding", () => {
  it("serves cached AgendaLX XML with an explicit UTF-8 charset", async () => {
    await env.RUN_GMC_GENERIC_CACHE_KV.put(AGENDA_LX_KEY, CACHED_RSS);
    const response = await request("/rss.agendaLx");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/rss+xml; charset=utf-8");
    expect(await response.text()).toBe(CACHED_RSS);
  });

  it("serves refreshed AgendaLX XML with an explicit UTF-8 charset", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json([
        { id: 1, link: "https://example.com/event", title: { rendered: PORTUGUESE_TITLE } },
      ]),
    );
    const response = await request("/rss.cacheAgendaLx", {
      headers: { Authorization: AUTHORIZATION },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/rss+xml; charset=utf-8");
    const rss = await response.text();
    expect(rss).toContain(PORTUGUESE_TITLE);
    expect(await env.RUN_GMC_GENERIC_CACHE_KV.get(AGENDA_LX_KEY)).toBe(rss);
  });

  it.each([true, false])(
    "serves X XML with an explicit UTF-8 charset (cached: %s)",
    async (cached) => {
      vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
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
      if (cached) {
        await env.RUN_GMC_X_CACHE_KV.put(X_CACHE_KEY, CACHED_RSS, {
          metadata: { expiresAt: Date.now() + 60_000 },
        });
      }
      const response = await request("/rss.x?userName=example&public=true", {
        headers: { Authorization: AUTHORIZATION },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("application/rss+xml; charset=utf-8");
      const rss = await response.text();
      expect(rss).toContain('<?xml version="1.0" encoding="utf-8"?>');
      expect(rss === CACHED_RSS).toBe(cached);
    },
  );
});
