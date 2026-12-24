import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import html from "./rss/scrapers/__fixtures__/nimas.html";
import { makeWorker } from "./worker";

const ORIGIN = "https://run.gmcabrita.com";
const credentials = {
  PRIVATE_BASIC_AUTH_PASSWORD: "password",
  PRIVATE_BASIC_AUTH_USERNAME: "test",
};
const authorization = `Basic ${btoa("test:password")}`;

const worker = () => makeWorker({ ...env, ...credentials });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("worker HTTP API", () => {
  it("asks for basic auth on private routes", async () => {
    const response = await worker().fetch(new Request(`${ORIGIN}/`));

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe('Basic realm="Secure Area"');
  });

  it("rejects an empty login when the credentials are not configured", async () => {
    const response = await makeWorker({
      ...env,
      PRIVATE_BASIC_AUTH_PASSWORD: "",
      PRIVATE_BASIC_AUTH_USERNAME: "",
    }).fetch(new Request(`${ORIGIN}/`, { headers: { Authorization: `Basic ${btoa(":")}` } }));

    expect(response.status).toBe(401);
  });

  it("rejects wrong credentials", async () => {
    const response = await worker().fetch(
      new Request(`${ORIGIN}/`, { headers: { Authorization: `Basic ${btoa("test:nope")}` } }),
    );

    expect(response.status).toBe(401);
  });

  it.each([
    "/bol.sendEventsByEmail",
    "/cinecartaz.sendPassatempoQuestionsByEmail",
    "/nosCinemas.sendMovieSessionsByEmail",
    "/rss.cacheAgendaLx",
    "/rss.sendCinecartazEntriesByEmail",
    "/rss.sendCinemaxRtpPassatemposEntriesByEmail",
  ])("does not run the job behind %s without credentials", async (path) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await worker().fetch(new Request(`${ORIGIN}${path}`));

    expect(response.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("lists every route on the index, one per feed", async () => {
    const response = await worker().fetch(
      new Request(`${ORIGIN}/`, { headers: { Authorization: authorization } }),
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(body).toContain('<a href="/rss.nimas" target="_blank">/rss.nimas</a>');
    expect(body).toContain('<a href="/letterboxd.gmcabrita.zip" target="_blank">');
    expect(body).toContain('POST <a href="/ics2gcal"');
    expect(body).not.toContain("/rss.:name");
  });

  it("serves a scraped feed as RSS with caching headers and a self link", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(html));

    const response = await worker().fetch(new Request(`${ORIGIN}/rss.nimas`));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/rss+xml; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=600");
    expect(body).toContain(
      `<atom:link href="${ORIGIN}/rss.nimas" rel="self" type="application/rss+xml"/>`,
    );
    expect(body).toContain("Laguna, Sharunas Bartas");
  });

  it("answers 500 when a scraper fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network down"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await worker().fetch(new Request(`${ORIGIN}/rss.nimas`));

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("Internal Server Error");
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it("answers 404 for unknown routes", async () => {
    const response = await worker().fetch(new Request(`${ORIGIN}/does-not-exist`));

    expect(response.status).toBe(404);
    expect(response.headers.get("Content-Type")).toBe("text/plain; charset=UTF-8");
    expect(await response.text()).toBe("404 Not Found");
  });

  it("matches paths exactly, without trailing-slash or case aliases", async () => {
    const paths = ["/rss.nimas/", "/RSS.nimas", "/bol.sendeventsbyemail"];
    const statuses = await Promise.all(
      paths.map(async (path) => (await worker().fetch(new Request(`${ORIGIN}${path}`))).status),
    );

    expect(statuses).toEqual([404, 404, 404]);
  });
});
