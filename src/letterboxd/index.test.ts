import { env } from "cloudflare:workers";
import { Effect, Option } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { makeTestLayer, runTest } from "../testing";
import { makeWorker } from "../worker";
import { LETTERBOXD_USERNAMES } from "./accounts";
import {
  getLetterboxdExport,
  getLetterboxdExportKvKey,
  getLetterboxdRejectedCookieKvKey,
} from "./index";

const cookies = {
  LETTERBOXD_GMCABRITA_COOKIE: "gmcabrita-cookie",
  LETTERBOXD_RAFAIDER_COOKIE: "rafaider-cookie",
};
const testLayer = makeTestLayer(cookies);
const OLD_ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x01]);
const NEW_ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x02]);
const NOW = Date.parse("2026-11-27T12:00:00Z");
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function zipResponse(bytes: Uint8Array = NEW_ZIP) {
  return new Response(bytes, { headers: { "content-type": "application/zip;charset=ISO-8859-1" } });
}

function signedOutResponse() {
  return new Response("<html>Sign in</html>", {
    headers: { "content-type": "text/html;charset=utf-8" },
  });
}

function cacheZip(bytes: Uint8Array, downloadedAt: number) {
  return env.RUN_GMC_GENERIC_CACHE_KV.put(getLetterboxdExportKvKey("gmcabrita"), bytes, {
    metadata: { downloadedAt },
  });
}

function bytes(zip: Option.Option<ArrayBuffer>) {
  return Option.getOrNull(Option.map(zip, (buffer) => new Uint8Array(buffer)));
}

// Sends the relay's requests straight to `fetcher`, so the tests see the
// Letterboxd request itself and the relay's own retries stay out of the way.
function getExport(
  username: "gmcabrita" | "rafaider",
  fetcher: typeof fetch,
  now: number,
  layer = testLayer,
) {
  const effect = Effect.gen(function* () {
    yield* TestClock.setTime(now);
    const client = yield* HttpClient.HttpClient;
    return yield* getLetterboxdExport(username).pipe(
      Effect.provideService(RelayHttpClient, client),
    );
  }).pipe(Effect.provideService(FetchHttpClient.Fetch, fetcher), Effect.provide(TestClock.layer()));
  return runTest(effect, layer);
}

describe("getLetterboxdExport", () => {
  beforeEach(async () => {
    for (const username of LETTERBOXD_USERNAMES) {
      await env.RUN_GMC_GENERIC_CACHE_KV.delete(getLetterboxdExportKvKey(username));
      await env.RUN_GMC_GENERIC_CACHE_KV.delete(getLetterboxdRejectedCookieKvKey(username));
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("downloads the export with the session cookie and caches it", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => zipResponse());

    expect(bytes(await getExport("gmcabrita", fetcher, NOW))).toEqual(NEW_ZIP);

    const request = new Request(...fetcher.mock.calls[0]);
    expect(request.url).toBe("https://letterboxd.com/data/export/");
    expect(request.headers.get("cookie")).toBe("letterboxd.user=gmcabrita-cookie");
    expect(
      new Uint8Array(
        (await env.RUN_GMC_GENERIC_CACHE_KV.get(
          getLetterboxdExportKvKey("gmcabrita"),
          "arrayBuffer",
        )) ?? new ArrayBuffer(0),
      ),
    ).toEqual(NEW_ZIP);
  });

  it("downloads and caches each account separately with its own cookie", async () => {
    await cacheZip(OLD_ZIP, NOW);
    const fetcher = vi.fn<typeof fetch>(async () => zipResponse());

    expect(bytes(await getExport("rafaider", fetcher, NOW))).toEqual(NEW_ZIP);
    expect(bytes(await getExport("gmcabrita", fetcher, NOW))).toEqual(OLD_ZIP);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(new Request(...fetcher.mock.calls[0]).headers.get("cookie")).toBe(
      "letterboxd.user=rafaider-cookie",
    );
  });

  it("serves a download from the last day without fetching", async () => {
    await cacheZip(OLD_ZIP, NOW - ONE_DAY_MS + 1);
    const fetcher = vi.fn<typeof fetch>(async () => zipResponse());

    expect(bytes(await getExport("gmcabrita", fetcher, NOW))).toEqual(OLD_ZIP);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("downloads again once the cached export is a day old", async () => {
    await cacheZip(OLD_ZIP, NOW - ONE_DAY_MS);

    expect(bytes(await getExport("gmcabrita", async () => zipResponse(), NOW))).toEqual(NEW_ZIP);
  });

  it("serves the stale export on a transient failure and retries on the next request", async () => {
    await cacheZip(OLD_ZIP, NOW - ONE_DAY_MS);
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }))
      .mockResolvedValueOnce(zipResponse());
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(bytes(await getExport("gmcabrita", fetcher, NOW))).toEqual(OLD_ZIP);
    expect(bytes(await getExport("gmcabrita", fetcher, NOW + 1))).toEqual(NEW_ZIP);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "LetterboxdExportError" }),
    );
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("serves the stale export when logged out and stops retrying with that cookie", async () => {
    await cacheZip(OLD_ZIP, NOW - ONE_DAY_MS);
    const fetcher = vi.fn<typeof fetch>(async () => signedOutResponse());
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(bytes(await getExport("gmcabrita", fetcher, NOW))).toEqual(OLD_ZIP);
    expect(bytes(await getExport("gmcabrita", fetcher, NOW + 1))).toEqual(OLD_ZIP);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "LetterboxdAuthError" }),
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("retries at once when the cookie secret changes after a rejection", async () => {
    await cacheZip(OLD_ZIP, NOW - ONE_DAY_MS);
    await getExport("gmcabrita", async () => signedOutResponse(), NOW);

    const newCookieLayer = makeTestLayer({
      ...cookies,
      LETTERBOXD_GMCABRITA_COOKIE: "new-gmcabrita-cookie",
    });
    expect(
      bytes(await getExport("gmcabrita", async () => zipResponse(), NOW, newCookieLayer)),
    ).toEqual(NEW_ZIP);
  });

  it("returns nothing when the download fails and nothing is cached", async () => {
    expect(Option.isNone(await getExport("gmcabrita", async () => signedOutResponse(), NOW))).toBe(
      true,
    );
  });
});

function requestZip() {
  return makeWorker({
    ...env,
    ...cookies,
    HTTP_RELAY_TOKEN: "relay-token",
    HTTP_RELAY_URL: "https://relay.example.com/fetch",
  }).fetch(new Request("https://run.gmcabrita.com/letterboxd.gmcabrita.zip"));
}

describe("GET /letterboxd.:username.zip", () => {
  beforeEach(async () => {
    await env.RUN_GMC_GENERIC_CACHE_KV.delete(getLetterboxdExportKvKey("gmcabrita"));
    await env.RUN_GMC_GENERIC_CACHE_KV.delete(getLetterboxdRejectedCookieKvKey("gmcabrita"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("serves the cached export as a zip download", async () => {
    await cacheZip(OLD_ZIP, Date.now());

    const response = await requestZip();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/zip");
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="letterboxd-gmcabrita.zip"',
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(OLD_ZIP);
  });

  it("answers 503 while no export is available", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => signedOutResponse());

    const response = await requestZip();

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("Letterboxd export for gmcabrita is not available yet");
  });
});
