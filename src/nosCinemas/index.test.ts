import { assert, it as effectIt } from "@effect/vitest";
import { Cause, Effect, Fiber } from "effect";
import { HttpClientError, HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestLayer, runTest } from "../testing";
import {
  buildNosCinemasEmail,
  decodeNosCinemasBody,
  extractNosCinemasAggregateFormatNumbers,
  filterNosCinemasSessions,
  getNosCinemasIdempotencyKey,
  NosCinemasRequestError,
  parseNosCinemasMovieSessions,
  parseNosCinemasSearchResults,
  retryNosCinemasRequest,
  sendNosCinemasSessionsForWatches,
} from "./index";
import type { NosCinemasRequestFailure } from "./index";
import sessionsJson from "./__fixtures__/dune-sessions.json";
import searchJson from "./__fixtures__/dune-search.json";

describe("nosCinemas search", () => {
  it("parses search results", () => {
    expect(parseNosCinemasSearchResults(searchJson)).toEqual([
      {
        title: "Dune - Duna: Parte Três (XLVISION ATMOS)",
        url: "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres--xlvision-atmos--562145351",
      },
      {
        title: "Dune - Duna: Parte Três",
        url: "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres-",
      },
      {
        title: "Dune - Duna: Parte Três (4DX)",
        url: "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres--4dx--542145351",
      },
      {
        title: "Dune - Duna: Parte Três (XVISION ATMOS)",
        url: "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres--xvision-atmos--552145351",
      },
      {
        title: "Dune - Duna: Parte Três (ATMOS)",
        url: "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres--atmos--512145351",
      },
      {
        title: "Dune - Duna: Parte Três",
        url: "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres-502145351",
      },
      {
        title: "Dune - Duna: Parte Três (IMAX)",
        url: "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres--imax--522145351",
      },
    ]);
  });

  it("extracts unique aggregate format numbers from a movie page", () => {
    const html = `
      <div data-aggregateformatnumber="0f091424-58c7-4949-b17a-9d3b06c64069"></div>
      <div data-aggregateformatnumber="0f091424-58c7-4949-b17a-9d3b06c64069"></div>
    `;
    expect(extractNosCinemasAggregateFormatNumbers(html)).toEqual([
      "0f091424-58c7-4949-b17a-9d3b06c64069",
    ]);
  });
});

describe("nosCinemas body decoding", () => {
  it("falls back to ISO-8859-1 when the bytes are not valid utf-8", () => {
    const latin1 = new ArrayBuffer(7);
    new Uint8Array(latin1).set([0x50, 0x61, 0x6c, 0xe1, 0x63, 0x69, 0x6f]);
    expect(decodeNosCinemasBody(latin1)).toBe("Palácio");
  });

  it("keeps valid utf-8", () => {
    const encoded = new TextEncoder().encode("Palácio");
    const utf8 = new ArrayBuffer(encoded.byteLength);
    new Uint8Array(utf8).set(encoded);
    expect(decodeNosCinemasBody(utf8)).toBe("Palácio");
  });
});

describe("nosCinemas session filtering", () => {
  it("keeps all sessions when no filters are set", () => {
    const sessions = filterNosCinemasSessions(sessionsJson, { keyword: "dune" });
    expect(sessions).toHaveLength(42);
  });

  it("filters by venue substring ignoring case and accents", () => {
    const sessions = filterNosCinemasSessions(sessionsJson, {
      keyword: "dune",
      venue: ["palacio do gelo"],
    });
    expect(sessions).toEqual([
      {
        date: "2026-12-15",
        format: "2d",
        room: "Sala 1",
        theater: "Cinemas NOS Palácio do Gelo",
        time: "21:00",
        type: "Normal",
        uuid: "ff218483-8bb4-47e8-8dbb-cb7fbe8f13e0",
        version: "VO",
      },
    ]);
  });

  it("filters by date and venue", () => {
    const sessions = filterNosCinemasSessions(sessionsJson, {
      date: ["2026-12-15"],
      keyword: "dune",
      venue: ["colombo"],
    });
    expect(sessions.length).toBe(4);
    expect(sessions[0]).toMatchObject({
      date: "2026-12-15",
      theater: "Cinemas NOS Colombo",
    });
  });

  it("returns no sessions for a date without screenings", () => {
    const sessions = filterNosCinemasSessions(sessionsJson, {
      date: ["2026-12-19"],
      keyword: "dune",
      venue: ["colombo"],
    });
    expect(sessions).toEqual([]);
  });

  it("supports multiple venues", () => {
    const sessions = filterNosCinemasSessions(sessionsJson, {
      keyword: "dune",
      venue: ["colombo", "almada"],
    });
    expect(new Set(sessions.map((session) => session.theater))).toEqual(
      new Set(["Cinemas NOS Colombo", "Cinemas NOS Almada Forum"]),
    );
  });
});

describe("nosCinemas sessions without a version", () => {
  // Shape seen on 2026-09-30 for CascaiShopping "infinity vision" sessions.
  const body = JSON.stringify({
    days: [
      {
        name: "Qua, 16 Dez",
        theaters: [
          {
            name: "Cinemas NOS CascaiShopping",
            sessions: [
              {
                description: "Sala 5",
                format: "infinity vision",
                operationalDate: "2026-12-16Z",
                time: "13:30",
                type: "Normal",
                uuid: "e0e009c2-971d-4d7a-8841-eb63c7f6bfb2",
              },
            ],
            theaterId: "1",
          },
        ],
      },
    ],
  });

  it("parses and renders the session", () => {
    const watch = { keyword: "doomsday" };
    const sessions = filterNosCinemasSessions(parseNosCinemasMovieSessions(body), watch);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].version).toBeUndefined();

    const email = buildNosCinemasEmail(watch, [
      {
        movie: { aggregateFormatNumber: "x", title: "Vingadores - Doomsday", url: "https://x" },
        sessions,
      },
    ]);
    expect(email.body).toContain("<td>infinity vision Normal</td>");
  });
});

describe("nosCinemas email", () => {
  const watch = { date: ["2026-12-15"], keyword: "dune", venue: ["colombo"] };
  const movie = {
    aggregateFormatNumber: "0f091424-58c7-4949-b17a-9d3b06c64069",
    title: "Dune - Duna: Parte Três",
    url: "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres-",
  };

  it("builds the subject and body", () => {
    const sessions = filterNosCinemasSessions(sessionsJson, watch);
    const { body, subject } = buildNosCinemasEmail(watch, [{ movie, sessions }]);
    expect(subject).toBe("[NOS Cinemas] dune: 4 sessions available");
    expect(body).toContain(movie.url);
    expect(body).toContain("Cinemas NOS Colombo");
    expect(body).toContain("dates: 2026-12-15 · venues: colombo");
  });

  it("derives the idempotency key from the matched session uuids", async () => {
    const sessions = filterNosCinemasSessions(sessionsJson, watch);
    const key = await getNosCinemasIdempotencyKey(watch, [{ movie, sessions }]);
    const sameKey = await getNosCinemasIdempotencyKey(watch, [
      { movie, sessions: [...sessions].reverse() },
    ]);
    const otherKey = await getNosCinemasIdempotencyKey(watch, [
      { movie, sessions: sessions.slice(1) },
    ]);

    expect(key).toMatch(/^nos-cinemas-dune-[0-9a-f]{64}$/);
    expect(sameKey).toBe(key);
    expect(otherKey).not.toBe(key);
  });
});

const failAttempts = (failure: NosCinemasRequestFailure, failingAttempts = Infinity) => {
  let attempts = 0;
  const request = Effect.suspend(() => {
    attempts++;
    return attempts <= failingAttempts ? Effect.fail(failure) : Effect.succeed("ok");
  });
  return { attempts: () => attempts, request };
};

const requestError = (status: number) =>
  new NosCinemasRequestError({ message: `failed with ${status}`, status, url: "https://x" });

const transportError = new HttpClientError.HttpClientError({
  reason: new HttpClientError.TransportError({
    cause: new TypeError("fetch failed"),
    request: HttpClientRequest.get("https://x"),
  }),
});

describe("nosCinemas request retries", () => {
  effectIt.effect("retries timeouts with exponential backoff and returns the first success", () =>
    Effect.gen(function* () {
      const { attempts, request } = failAttempts(new Cause.TimeoutError(), 2);
      const fiber = yield* retryNosCinemasRequest(request).pipe(Effect.forkChild);

      yield* TestClock.adjust("999 millis");
      assert.strictEqual(attempts(), 1);
      yield* TestClock.adjust("1 millis");
      assert.strictEqual(attempts(), 2);
      yield* TestClock.adjust("1999 millis");
      assert.strictEqual(attempts(), 2);
      yield* TestClock.adjust("1 millis");

      assert.strictEqual(yield* Fiber.join(fiber), "ok");
      assert.strictEqual(attempts(), 3);
    }),
  );

  effectIt.effect("fails with the last error after the retry budget is spent", () =>
    Effect.gen(function* () {
      const { attempts, request } = failAttempts(transportError);
      const fiber = yield* retryNosCinemasRequest(request, { retryCount: 2 }).pipe(
        Effect.flip,
        Effect.forkChild,
      );
      yield* TestClock.adjust("1 minute");

      assert.strictEqual(yield* Fiber.join(fiber), transportError);
      assert.strictEqual(attempts(), 3);
    }),
  );

  effectIt.effect("does not retry non transient errors", () =>
    Effect.gen(function* () {
      const notFound = requestError(404);
      const { attempts, request } = failAttempts(notFound);

      assert.strictEqual(yield* Effect.flip(retryNosCinemasRequest(request)), notFound);
      assert.strictEqual(attempts(), 1);
    }),
  );

  effectIt.effect("retries server errors and rate limits but not invalid URLs", () =>
    Effect.gen(function* () {
      const invalidUrlError = new HttpClientError.HttpClientError({
        reason: new HttpClientError.InvalidUrlError({
          request: HttpClientRequest.get("https://x"),
        }),
      });
      const cases: Array<[NosCinemasRequestFailure, number]> = [
        [requestError(503), 2],
        [requestError(429), 2],
        [invalidUrlError, 1],
      ];
      for (const [failure, expectedAttempts] of cases) {
        const { attempts, request } = failAttempts(failure);
        const fiber = yield* retryNosCinemasRequest(request, { retryCount: 1 }).pipe(
          Effect.flip,
          Effect.forkChild,
        );
        yield* TestClock.adjust("1 minute");

        assert.strictEqual(yield* Fiber.join(fiber), failure);
        assert.strictEqual(attempts(), expectedAttempts);
      }
    }),
  );
});

describe("sendNosCinemasSessionsForWatches", () => {
  const AGGREGATE_ID = "0f091424-58c7-4949-b17a-9d3b06c64069";
  const OTHER_AGGREGATE_ID = "11111111-58c7-4949-b17a-9d3b06c64069";
  const watch = { date: ["2026-12-15"], keyword: "dune", venue: ["colombo"] };

  beforeEach(async () => {
    const { keys } = await env.RUN_GMC_EMAIL_IDEMPOTENCY_KV.list({ prefix: "nos-cinemas-" });
    await Promise.all(keys.map(({ name }) => env.RUN_GMC_EMAIL_IDEMPOTENCY_KV.delete(name)));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockNosCinemas(sessionsResponse: () => Response) {
    return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(new Request(input).url);
      if (url.pathname.includes("searchresults")) {
        return Response.json(searchJson);
      }
      if (url.pathname.startsWith("/filmes/")) {
        const id = url.pathname.includes("imax") ? OTHER_AGGREGATE_ID : AGGREGATE_ID;
        return new Response(`<div data-aggregateformatnumber="${id}"></div>`);
      }
      if (url.searchParams.get("aggregateMovieId") === AGGREGATE_ID) {
        return sessionsResponse();
      }
      return Response.json(
        { errorCode: "NOK-500", errorMessage: "Upstream service error", status: "NOK" },
        { status: 502 },
      );
    });
  }

  it("emails the matched sessions once and treats the upstream 502 as no sessions", async () => {
    const fetchSpy = mockNosCinemas(() => Response.json(sessionsJson));

    const [result] = await runTest(sendNosCinemasSessionsForWatches([watch]));
    expect(new Request(fetchSpy.mock.calls[0][0]).url).toBe(
      "https://www.cinemas.nos.pt/content/cinemas/language-masters/pt/cinemas.searchresults.json/_jcr_content/root/header/search?fulltext=dune&resultsOffset=0",
    );
    expect(result.sent).toBe(true);
    expect(result.matches.map((match) => match.movie)).toEqual([
      {
        aggregateFormatNumber: AGGREGATE_ID,
        title: "Dune - Duna: Parte Três",
        url: "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres-",
      },
    ]);
    expect(result.matches[0].sessions).toHaveLength(4);

    const [again] = await runTest(sendNosCinemasSessionsForWatches([watch]));
    expect(again.sent).toBe(false);
  });

  effectIt.effect("fails a watch on other 5xx sessions responses", () =>
    Effect.gen(function* () {
      const responses = [
        () => new Response("<html>Bad Gateway</html>", { status: 502 }),
        () =>
          Response.json(
            { errorCode: "NOK-500", errorMessage: "Upstream service error", status: "NOK" },
            { status: 500 },
          ),
      ];
      for (const response of responses) {
        mockNosCinemas(response);
        const fiber = yield* sendNosCinemasSessionsForWatches([watch]).pipe(
          Effect.flip,
          Effect.forkChild,
        );
        while (fiber.pollUnsafe() === undefined) {
          yield* Effect.promise(
            () =>
              new Promise((resolve) => {
                setTimeout(resolve, 0);
              }),
          );
          yield* TestClock.adjust("10 seconds");
        }

        const error = yield* Fiber.join(fiber);
        assert.instanceOf(error, AggregateError);
        assert.deepStrictEqual(
          error.errors.map((failure: Error) => failure.message),
          ['NOS Cinemas watch "dune" failed'],
        );
        vi.restoreAllMocks();
      }
    }).pipe(Effect.provide(TestLayer)),
  );

  it("reports each failed watch by keyword", async () => {
    mockNosCinemas(() => new Response("not found", { status: 404 }));

    await expect(
      runTest(sendNosCinemasSessionsForWatches([watch, { keyword: "other" }])),
    ).rejects.toMatchObject({
      errors: [
        { message: 'NOS Cinemas watch "dune" failed' },
        { message: 'NOS Cinemas watch "other" failed' },
      ],
    });
  });
});
